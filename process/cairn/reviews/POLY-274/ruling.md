# POLY-274 ruling: the shell sandbox is off

seceng, 2026-12-25, on 138ce2c1d. The decision is the Principal's (POLY-274, SECURITY R-46). This file says what goes, what stays and why it still holds, and what would mislead if left as it is.

Measured from a teammate shell in a worktree: the main checkout's `.claude/settings.json`, `.claude/skills`, `.git/config`, `~/.claude/settings.json`, `~/Library/pnpm`, `~/.zshrc` and `~/.ssh` are all writable (access check, nothing written); `https://example.com` answers 200; the SSH agent socket is reachable and held no key; the GitHub token has `admin` on the repository; `main` requires a pull request with 0 approving reviews and the `cairn` and `app` checks, admins included, no force-push.

## 1. Removed

1. The `sandbox` block in `.claude/settings.json` (the Principal's commit), then `.claude/settings.local.json`. **Order matters:** the local file is what keeps the sandbox off while the block is in the main checkout. Delete it only after the block's removal is merged and pulled there.
2. `scripts/sandbox/probe.py` and `pnpm_run.py`, with their tests. The probe can only print `sandbox off`; pnpm's `/tmp` locks need no helper.
3. Every procedure whose only reason was a sandbox refusal: `!` commands for pulls, SSH reads, worktree removal and `pre-pr`, and the `TMPDIR`/`XDG_CACHE_HOME` settings.
4. The limits that existed only because of the sandbox: the user-wide host list, the log hosts, the shared `$TMPDIR`, the shared-store limit, the metrics-commit route, the phone-approval design.

`process/cairn/reviews/POLY-224/` and the earlier DECISIONS entries stay unedited: they are records.

## 2. Kept, and why each is sound without the sandbox

| Item | Why it holds |
|---|---|
| Write-tool refusal outside a worktree | Enforced by Claude Code, not the sandbox. It covers file tools only; the rule "never retry a refused write from the shell" is now the only thing covering the shell, so it stays in every agent file. |
| Worktree identity hook | Its target comes from the harness's `cwd` and it follows no link, so it needs no sandbox. What it loses: a teammate's shell can now change the identity afterwards. It is attribution, not proof. |
| Test-run pending file and hook | Works in either state; it keeps teammates out of the main file. |
| Skip gates (`sandbox-gate.ts`, `_sandboxed`, chromium gate) | They skip only when a home write is refused and `CI` is unset. With the sandbox off they never skip, so more tests run locally, not fewer. |
| PDFs in CI, `scripts/pdf-fetch.sh` | Read-only token, no secret, locked renderer, checked run. None of it depends on the Mac. |
| `::error` annotations | CI only. |
| Colima shares `/tmp/colima` only | A Colima setting; a container still cannot see the home folder. |
| `git push` without `-u`, `gh pr create --head` | The shared `.git/config` is still shared by every worktree. |
| `install.sh` temp-folder guard | It still keeps root code out of `/private/tmp/claude*`, where agent scratch files live. It no longer separates the Principal's terminal from agent shells: `/var/folders/…/T`, the default for both, is writable by both. POLY-269 is the fix. |

## 3. Unsafe or misleading if left as is (14)

**qa-274 (4)**
1. `tests/workflow/test_poly224_sandbox_block.py`: pins the block and refuses a `sandbox` key in the local file, so it is red in the main checkout today. Remove it, with its name in `infra/ci/anchor.mjs:13`, `tests/ci/anchor.test.ts:62,305` and `tests/workflow/test_cairn_test_boundary.py:564`.
2. `tests/workflow/test_poly224_probe*.py` (4 files) and `test_poly224_pnpm_run.py`: remove with the scripts. `test_poly224_probe.py` is on the same three lists.
3. `tests/workflow/test_poly224_skill_text.py`: `WorkflowNamesTheSandboxTests` demands a staging `!` command and a sandbox section, and `test_a_refused_removal_becomes_a_bang_command…` demands a `!` step. Remove these; keep the no-`-u`, `--head`, teardown-order and `--force`/`-D` tests.
4. `tests/infra/ops/test_install_tmp_guard.py`: keep every case. `GUARD_TEXT` follows item 9's wording; agree it with devops-274.

**devops-274 (7)**

5. `process/WORKFLOW.md` § Sandbox for teammate shells: says shells are confined and that refusals happen. Replace it with the off state and the procedures that remain. It must say that a teammate's shell can write the main checkout and that the protocol rule is what forbids it.
6. `/merge-pr` lines 128 and 139–142: "with the sandbox on" clauses. Line 139 also calls the reviewed copy "the only route to the shared folder"; it is not. Add: before the carry, the lead reads `git status --porcelain` in the main checkout and treats an unexplained change, agent memory included, as unreviewed.
7. `/start-feature` line 56, `/finish-feature` line 133, `/finish-doc-update` line 63: the reason given for no `-u` is a refusal. The reason is the shared file.
8. `/export-doc` lines 26 and 64, `.github/workflows/pdf.yml` line 1: the reason given is that Chrome cannot start. The reason is the locked renderer and the read-only token. A local render works.
9. `infra/ops/install.sh` lines 32–36: the comment and message say "sandbox temp area". Say "agent temp area"; the checks do not change.
10. `scripts/sandbox/`: remove (§ 1.2).
11. Comments in `.claude/hooks/worktree_identity.py`, `.claude/hooks/test_run_record.py` and `scripts/cairn/run_tests.py:515`: they explain the code by a refusal. Comment-only edits; I read them at the sha.

**Lead / Principal (3)**

12. POLY-269's last criterion says a terminal outside Claude Code is the interim protection. It protects nothing now; drop the claim.
13. `process/STATE.md` "Before it": says the sandbox is on.
14. SECURITY R-10's rationale says branch protection "already prevents unreviewed merges". GitHub requires 0 approvals, and the token on this Mac can merge or lift the protection. Corrected to these facts in SECURITY 1.77.1, after the Principal acknowledged them on 2026-12-25; he sees the line in the PR before the merge.

Inert, no action needed: `strictAllowlist` and the 145 hosts in the Principal's user settings. They do nothing while the sandbox is off, and would apply again in any project that turns it on.

## 4. Follow-up issues

| Issue | With the sandbox off |
|---|---|
| POLY-267 | Close. A store per checkout separated checkouts only while shells could not write each other's files. |
| POLY-269 | Keep, P1, and the most important of the six: it is the one open route to root on the box. Rewrite the last criterion (item 12). |
| POLY-270 | Close. `git worktree add` is no longer refused. The full `pre-pr` run in an agent shell is unmeasured. |
| POLY-271 | Close. There is nothing to leave, so no wrapper. |
| POLY-272 | Keep unchanged. It is about the CI renderer. |
| POLY-273 | Close. Move its last criterion (the `test_milestone_windows_cache` timing red and `::stop-commands::` around printed test output) to an open issue. |
