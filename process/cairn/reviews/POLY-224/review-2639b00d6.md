# POLY-224 stage 2: seceng closing review of 2639b00d6

Range `7011a379e..2639b00d6`, over `infra/ops/install.sh`, `scripts/sandbox/**`, `scripts/export-pdf.sh`, the test gates (`tests/db/helpers/sandbox-gate.ts` and its sites, the Python skip rules, the parser and import gates), `tests/db/helpers/secret-env.ts` and the WORKFLOW lines. Judged against `ruling.md` Addenda 2 to 11. Read only; no suite run (CI run 51159968281 is the evidence).

| Axis | Result | Evidence |
|---|---|---|
| L13 (Add. 2) | holds. User `sandbox` must be exactly `network.{strictAllowlist: true, allowedDomains}`, each host in the project list; an unreadable project list fails closed | `probe.py` `user_settings_checks` |
| pnpm helper (Add. 3) | holds. Per command, `lstat` real folder, uid, 0700; L8 uses it | `scripts/sandbox/pnpm_run.py` |
| install.sh guard (Add. 3, 10) | holds, with nits N1–N3. Resolved with `pwd -P`, exit 2 before any git or ssh, no switch; `POLY_INSTALL_*` pinned absent | `install.sh` lines 31–38; `test_install_tmp_guard.py` |
| T7 teardown (Add. 3) | not in this range (procedure text); read at the loop's own teardown | — |
| Test skips (Add. 3, 5, 8, 11) | hold. Every site skips only on its own seen fault, with the sandbox detected and `CI` unset, and registers a failing test otherwise; parser and import probe one bind per file, never a child's exit | `sandbox-gate.ts` `gateFile`/`mayskip`; `server.test.ts`, `parser-client.test.ts`; `web-server-limits` (`rssMiB` no longer crashes), `web-server-start` |
| Chrome-gate pins (Add. 11), the one file added after 6213592d0 | hold. Each site skips only when sandboxed with `CI` unset, and fails otherwise; any other start failure or a hung probe is not the refusal; one probe per binary | `tests/workflow/test_poly224_chrome_gate.py` |
| 19 child exits shown to be `EPERM` (Add. 8) | done | `unit-suite-and-unix-sockets.md` § 5 |
| `secret-env.ts` (Add. 5) | holds. Removes names only; `check.ts` and the registry unchanged | file |
| export-pdf `mktemp` | holds; the PDF itself stays a `!` command | `export-pdf.sh` |
| Full `pre-pr` as a `!` command (Add. 6 fallback) | **one change needed (F1)** | `process/WORKFLOW.md`, `pre-pr-checkout.md` |
| CI evidence, 0 skips per gated file | waits on run 51159968281 | — |

**F1 (must fix before the merge, text only).** `pre-pr-checkout.md` says the full `pre-pr` line "goes after `!`" in Claude Code. Whether a `!` command inherits `TMPDIR=/tmp/claude-501` is unmeasured. If it does, the clean checkout and the actionlint binary are staged in the folder every sandboxed session of this user shares, and then run **outside** the sandbox. That is Addendum 6's route, made worse. Until `! echo $TMPDIR` is read, the ruled form is the Principal's own terminal only, or the `!` line with `TMPDIR="$PWD/temp/tmp"` set and the folder made at 0700 first. This applies to `pre-pr-checkout.md` and to WORKFLOW's `pnpm pre-pr` bullet. Also, R-SBX-5: the full run executes the branch's code unsandboxed, so the lead names a sha whose diff has been reviewed, never a fresh teammate push.

**N1 (nit, cheap).** `mktemp -d "${TMPDIR:-/tmp}/…"` re-reads `TMPDIR` after the guard checked `$tmp_base`. A `TMPDIR` that is a link someone else can flip between the two reads gets past the check. That needs the Principal's own `TMPDIR` to be such a link, which is unlikely. The fix is one word: `mktemp -d "$tmp_base/polycarpic-install.XXXXXX"`.

**N2 (nit).** The arm matches `/private/tmp/claude*`, the macOS form. On a Linux laptop the sandbox's temp folder is `/tmp/claude-<uid>`, unmatched. The operator's laptop is a Mac, so this is not a gap today; adding `/tmp/claude*` costs nothing.

**N3, the macOS-only half of the guard test: acceptable, with one CI pin.** The `/private/tmp/claude` arm needs a real folder there, which a Linux runner cannot have without root, so `skipUnless(darwin)` makes it a standing skip in CI. The guard's job is the Mac, where it does run: locally, and in the session-folder test in every sandboxed run. The risk is an edit that drops the arm and stays green in CI. Close it with a text pin that runs everywhere: `install.sh` holds the `/private/tmp/claude*` arm in the `case` before its first `repo_git` call. Alternatively, CI creates the folder with `sudo` and runs the real case. Either way, this one named skip is exempt from the 0-skips evidence; nothing else is.

## Waiting on the Principal

1. **Host list option A to D** (`strict-allowlist.md` § 3; recommendation B: staging off the user list, staging HTTPS checks become `!` commands). If B, probe L6 moves to MANUAL and L13 fails on staging in the user list.
2. **Removing the four `excludedCommands` from the main checkout's `.claude/settings.local.json`** (Addendum 4). They reach every teammate now (measured). Until they are gone, every teammate has an unsandboxed `ps` and `git worktree remove`, and probe L13 stays red.
3. **`! echo $TMPDIR`** at the Claude Code prompt, which decides F1's `!` form and the `install.sh` interim rule. Until it is read: `install.sh` and the full `pre-pr` run from the Principal's own terminal.
4. **P3 sign-off.** The open limits in C-99 move to accepted risks only after the probe passes in both modes and the Principal signs the new ones as worded. New since P3: the user-wide host list, the box install's laptop temp folder (until POLY-269), and the shared `$TMPDIR`.
5. **Files to raise (lead):** POLY-269 is the box-side content check. The `pre-pr` clean-checkout clone has its own issue, under Addendum 7's condition.

Verdict: **pass, on F1.** F1 is a text change in two files. N1 to N3 are small and recommended; N3's pin is the condition for the one CI skip.
