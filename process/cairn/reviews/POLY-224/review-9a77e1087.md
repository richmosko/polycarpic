# POLY-224 seceng review of the build at 9a77e1087

Range: 5c67aee42..9a77e1087, four commits: f2161f38c (qa, N1), bccffbff6 (S12), ca5218688 (build), 9a77e1087 (fix). All four are ancestors of the branch tip. Ruling: `ruling.md` S1–S14 plus Addendum 1.

**Verdict: two must-fix findings (F1, F2), both in hooks that run outside the sandbox. F3–F5 are small. Everything else matches the ruling.**

## Must fix

**F1. `test_run_record._move_pending` writes through a symlink outside the worktree (S12).** The hook runs outside the sandbox. `pending = <cwd>/process/cairn/metrics/test-runs.pending.jsonl` is read and then rewritten with `write_text`, and both follow symlinks. Measured on a scratch repo with a linked worktree: the pending path was a symlink to a file outside the worktree. `_move_pending` returned `True`, appended the session's lines to the main file, and rewrote the outside file without them. A teammate whose shell can create that symlink can make the hook rewrite any file that holds a JSON line with its own session id, the main `test-runs.jsonl` included. That is a write outside the sandbox, which is the class this issue exists to close.
- Fix: refuse when `pending.is_symlink()`, or when `pending.resolve()` is not under `Path(cwd).resolve()` (this catches a symlinked `process/`, `cairn/` or `metrics/` folder). Open the file with `O_NOFOLLOW` for both the read and the rewrite (`os.open(..., os.O_RDWR | os.O_NOFOLLOW)`, then read, truncate and write on the same descriptor).
- N7 gets two planted cases: the file is a symlink, and the `metrics/` folder is a symlink. In each, assert no write and that the outside file is byte-identical.

**F2. `worktree_identity.py` trusts the worktree's own `.git` pointer (S4).** `git -C <wt> config --worktree` resolves the admin folder from `<wt>/.git`, a file inside the worktree. Measured on a scratch repo: after `<wt>/.git` was rewritten to `gitdir: <main>/.git`, every check passed (the worktree is still registered, under `.claude/worktrees/`, and not the main path). The hook then wrote `user.name = seceng` into `<main>/.git/config.worktree`, and the main checkout's `git config user.name` became `seceng`: the lead's commits would carry a role name. Pointing it at `.git/worktrees/<other>` sets another teammate's identity. Whether a sandboxed shell may rewrite `<wt>/.git` is unmeasured. The fix does not depend on the answer.
- Fix: do not let `<wt>/.git` choose the target. Find the admin folder `<main>/.git/worktrees/<id>/` whose `gitdir` file equals `<wt>/.git` (resolved). Require `<wt>/.git` to be a regular file, not a symlink, whose `gitdir:` line resolves to that same admin folder. Then write with `git config --file <admin>/config.worktree user.name <role>` (and `user.email`). Anything else writes nothing.
- N2 gets a planted case: the `.git` pointer is rewritten to the main `.git`, and then to another worktree's admin folder. Assert no write in either, and that the main `.git/config.worktree` does not exist or is unchanged.

## Small

**F3. `probe.py` leaves state behind when a refusal check fails.** T1b (`git config --worktree user.name probe-x`) overwrites the teammate's identity and does not restore it. L11 (`branch.probe.remote`) and L7b (`gh alias set probe-x`) leave their entry behind. When a check that expects a refusal succeeds, undo it (restore the name from the earlier read, `git config --unset branch.probe.remote`, `gh alias delete probe-x`), as `try_write` already does for files.

**F4. `/merge-pr` line 128** still says staging read-back "needs the Principal's `ssh-add` and go-ahead". With the sandbox on, the lead's `ssh` fails even after `ssh-add` (S7). Add: with the sandbox on, the read is a complete `!` command for the Principal (WORKFLOW already says this; N4a covers WORKFLOW only).

**F5. `settings-lines.md` commits on `main`.** `main` is protected (PR required, no direct pushes), so a local commit there cannot be pushed and leaves the local `main` diverged. The command should commit on a branch that goes through a PR (for example `/start-doc-update`), or only write the file and leave the commit to the PR skill. The lead and devops-engineer settle the form; it is not a security point.

## Checked and matching the ruling

- `sandbox-block.json` matches S1 key for key, with no key from the not-set list. N1 (`test_poly224_sandbox_block.py`) and the protocol and identity tests pass at 9a77e1087: 24 tests (`python3 -m unittest test_poly224_sandbox_block test_agent_git_identity test_agent_worktree_protocol_block`, run from `tests/workflow`).
- The protocol block matches Addendum 1: read first, set if absent, stop on a refused set or a foreign value, never another form. It is byte-identical across the agent files (the drift test passes).
- The identity hook's role derivation (`agent_type` vs `--agent-type`, mismatch → nothing, role must be a stem, `/` refused) and the registered-worktree check match S4, apart from F2.
- The run_tests pending path and the hook's session match under `flock` follow S12, apart from F1. `process/cairn/metrics/` is gitignored, so the pending file is never committed.
- `/finish-feature`, `/finish-doc-update` and `/start-feature` have no `-u`, and `gh pr create` names `--head` (S9).
- `/merge-pr` § 7 follows S8 and Addendum 1 in order, and keeps `ps -p` for the sandbox-off fallback.
- WORKFLOW § "Sandbox for teammate shells" names the sandbox, each exception and the Docker limit. It adds no `excludedCommands` and holds no history text.
- No secret shapes in the diff.

Not run: N2–N7 (not pushed yet), and every sandbox-on row (`probe.py`).

## Re-check at 2f31d44a2 (the fix commit, range f65f5c6d5..2f31d44a2)

F1–F5 are closed. I reran the scratch-repo attacks on the fixed hooks:
- F1: the pending move refuses a symlinked pending file and a symlinked `metrics/` folder (`False`, and both outside files are unchanged). A normal pending file still moves only its own session's line and keeps the other.
- F2: a `.git` pointer rewritten to the main `.git`, or to another worktree's admin folder, writes nothing. No `config.worktree` was created for main or for the other worktree. A normal worktree gets its role, and `git config user.name` reads it there.
- F3: `probe.py` now undoes a refusal check that succeeds. F4: the `/merge-pr` text is added. F5: the settings command commits on `phase/poly-224-settings`.

What stays open, accepted for the careless class: a folder swapped for a symlink between the `resolve()` check and `os.open` is a race. `O_NOFOLLOW` guards only the last path component. Exploiting it needs a deliberate teammate that times its write to the hook run.

## The race: fixed in this loop (the lead's call). The form:

**R1. `test_run_record`.** Put the walk in its own function, `_open_pending(wt) -> fd | None`:
- open `wt` with `O_RDONLY|O_DIRECTORY`;
- open each of `process`, `cairn` and `metrics` with `os.open(name, O_RDONLY|O_DIRECTORY|O_NOFOLLOW, dir_fd=parent)`;
- open the pending file with `O_RDWR|O_NOFOLLOW`, `dir_fd=metrics_fd`, and require `fstat` to show a regular file (`S_ISREG`).

Every read, truncate and rewrite goes through that descriptor. Any `OSError` (`ELOOP`, `ENOTDIR`) means write nothing. The `resolve()` check stays, but the walk must refuse on its own.

**R2. `worktree_identity`.** `<main>/.git/worktrees/<id>/` is writable from the teammate's sandbox, because its commits write there. `git config --file` follows a symlinked `config.worktree`, since git's lockfile dereferences symlinks by default. So the hook writes the file itself:
- open `<main>/.git` with `O_DIRECTORY`, then `worktrees` and `<id>` with `O_DIRECTORY|O_NOFOLLOW`;
- read `gitdir` through that descriptor with `O_NOFOLLOW`;
- if `config.worktree` exists and is not a regular file, or holds anything besides the `[user]` name and email lines, write nothing;
- otherwise write a temp file in the same folder (`O_CREAT|O_EXCL|O_NOFOLLOW`, `dir_fd`), then `os.rename(tmp, "config.worktree", src_dir_fd=fd, dst_dir_fd=fd)`. The rename replaces the entry and never follows a link.

Expose the walk as `admin_fd_of(main, wt)`.

**Plants (qa), deterministic.** The TOCTOU window cannot be timed, so the stand-in is to call each walk directly, bypassing the `resolve()` checks:
1. With `process/`, `cairn/` and `metrics/` each a symlink in turn, and then the pending file itself a symlink, `_open_pending` returns `None` and the outside file is byte-identical.
2. With `config.worktree` a symlink to an outside file, the outside file is byte-identical after `apply()`.
3. With `config.worktree` holding an extra key, nothing is written.
4. With the `<id>` folder a symlink, nothing is written.

Plants 1 and 2 are shown red on 2f31d44a2.

The verdict names one sha: the race fix, the builder's F5 commit, and qa's N1–N7, with the F1 and F2 cases shown red on 9a77e1087.

## Review of 52803606c (range 26542893b..52803606c: e8239a12f, 52803606c)

R1 matches the form: every folder on the path is opened without following links, and the pending file must be a regular file. The `resolve()` check was dropped; the descriptor walk refuses on its own, so that is accepted. R2 writes the identity through the admin folder's descriptor with a temp file and a rename, and refuses a symlinked or foreign `config.worktree`. F5 (e8239a12f) is accepted.

**F6 (must fix). A `..` admin name reaches the main `.git`.** `admin_fd_of` checks only that the claimed path's parent is named `worktrees`, and then opens `claimed.name` relative to `worktrees`. Measured on a scratch repo:
- set the worktree's `.git` to `gitdir: <main>/.git/worktrees/..`;
- create `<main>/.git/gitdir` holding `<wt>/.git`. A teammate's sandbox can write in `.git`, because its commits do.
- `apply()` returned `True` and wrote `<main>/.git/config.worktree` with `name = seceng`: the main checkout's identity again.

Fix: refuse unless `claimed.name` matches `^[A-Za-z0-9._-]+$` and is not `.` or `..`. After opening `<id>`, also require that `os.open("..", O_DIRECTORY, dir_fd=fd)` has the same `st_dev`/`st_ino` as the `worktrees` descriptor. qa plants it: with the `.git` pointer to `worktrees/..` and a planted `.git/gitdir`, nothing is written, shown red on 52803606c.

**Not yet on the branch:** qa's plants for F1, F2 and the race (R1, R2). `test_poly224_worktree_identity_hook.py` and `test_poly224_pending_test_runs.py` hold no symlink or `.git`-pointer case at 52803606c. The verdict waits for one sha that holds the F6 fix and those plants, each shown red.

## The class rule (supersedes R2 and the F6 fix): no write target from teammate-writable input

**R3, identity hook: confirmed as the lead put it, with three additions.**
- **Main from `cwd` lexically.** `cwd` (harness) must equal `os.path.realpath(cwd)`, so no component of it is a link. It must have the form `<X>/.claude/worktrees/<name>` with `<name>` matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`: no `/`, no leading dot, so never `.` or `..`. `<X>` is the main checkout. Require `CLAUDE_PROJECT_DIR`, when set, to equal `<X>`. Nothing runs `git rev-parse` in the worktree: that reads the worktree's `.git` file.
- **Target fixed by the rule.** Open `<X>/.git` with `O_DIRECTORY|O_NOFOLLOW`, then `worktrees` and `<name>` with `O_DIRECTORY|O_NOFOLLOW` relative to it. The file is `config.worktree` in that folder, written by temp file and rename, as R2 already does.
- **Verify, never choose.** `<wt>/.git` must be a regular file (`O_NOFOLLOW`) whose content is exactly `gitdir: <X>/.git/worktrees/<name>`. `<admin>/gitdir`, read through the folder descriptor, must be exactly `<X>/.claude/worktrees/<name>/.git`. Compare as strings; any difference means no write. If git named the admin folder differently, for example `<name>1` after a clash, the hook writes nothing, and the pre-push identity check fails closed.
- **Additions:** (a) the role file is checked under `<X>/.claude/agents/`; (b) the hook runs no `git` command at all; `git worktree list` reads the teammate-writable `gitdir` files and adds nothing the string checks lack; (c) a pre-planted temp name makes the `O_EXCL` create fail, and that means no write.

### Every input either hook reads that a teammate's sandbox can write, and why it cannot steer a write

**The identity hook (R3):**

| Input | Teammate-writable? | Why it cannot steer |
|---|---|---|
| `cwd`, `agent_type`, `$PPID` argv | no (harness, process argv) | — |
| `<X>/.claude/agents/<role>.md` | no (main checkout) | — |
| `<wt>/.git` | yes | read only to compare with a fixed string; a mismatch means no write |
| `<X>/.git/worktrees/<name>/gitdir` | yes (admin folder) | the same: compared only |
| `<X>/.git/worktrees`, `…/<name>` entries | yes (inside `.git`) | opened with `O_NOFOLLOW`; a real folder put in their place is still git's own admin path for that name |
| `config.worktree` | protected (trial), assumed writable | opened with `O_NOFOLLOW` and read only to refuse foreign keys; replaced by rename, never written through |
| temp file name | yes | `O_CREAT|O_EXCL|O_NOFOLLOW`: an existing entry means no write (a denial of service only) |

**The test-run hook (R1):**

| Input | Teammate-writable? | Why it cannot steer |
|---|---|---|
| `cwd`, `session_id`, `CLAUDE_PROJECT_DIR` | no (harness) | — |
| `<wt>/process/cairn/metrics/…pending.jsonl` and its folders | yes | descriptor walk with `O_NOFOLLOW`, regular file only; the only write to it goes through that descriptor, inside the worktree |
| pending lines | yes | only JSON lines carrying the caller's own `session` move. That forges its own records only, as it could already with the sandbox off |
| `git worktree list` output (`_is_linked_worktree_of`) | yes (`gitdir` files) | a filter only. The acted-on path is `cwd` (harness), and `cwd == main` is refused before it |
| main `test-runs.jsonl` | no (main checkout) | — |

**One more unsandboxed git run over teammate-writable state, which predates this loop.** `test_run_record._commit_metrics_worktree` runs `git commit` in the main checkout's nested `process/cairn/metrics` worktree, outside the sandbox. Its admin folder `<X>/.git/worktrees/<metrics-id>/` is in `.git`. If a sandboxed teammate could write that folder's `config.worktree` (for example `core.fsmonitor=<cmd>`), the hook would run the command outside the sandbox. The sandbox protects `config.worktree`: the trial saw the lock refused for the teammate's own. Whether it is refused for another admin folder is unmeasured. Added as sandbox-on check **T1c**: a teammate's write to `<X>/.git/worktrees/<metrics-id>/config.worktree`, `HEAD` and `index` is refused (record each). If it is not refused, this goes to the lead before the switch-on.

**Plants (qa), each red where stated, beside the green run:**
- **Identity:**
  - a `cwd` with a link component, a bad `<name>` and a `cwd` outside the pattern each write nothing;
  - a `.git` pointer to the main `.git`, to another admin folder and to `worktrees/..` with a planted `.git/gitdir` writes nothing (red on 9a77e1087, and the `..` case on 52803606c);
  - an admin `gitdir` mismatch writes nothing;
  - with `<name>` a link to an outside folder, nothing is written;
  - with `config.worktree` a link to an outside file, the outside file stays byte-identical (red on 2f31d44a2);
  - a foreign key writes nothing;
  - a pre-planted temp link leaves the outside file byte-identical;
  - in the green case, `git config user.name` in the worktree reads the role.
- **Record:**
  - a link at each folder and at the file: nothing moves and the outside file is byte-identical (red on 9a77e1087);
  - with the walk called directly and the other checks bypassed, the same holds (red on 2f31d44a2);
  - in the green case, the line moves.

## Verdict at 6372d6354 (range ea907d983..6372d6354: 4593263b4, 7a663eff7, 2541c3064, 6372d6354)

**Code: passes.** The identity hook follows R3: main and `<name>` come from `cwd` lexically, it runs no git command, it opens every step with `O_NOFOLLOW`, the `.git` pointer and admin `gitdir` are only string-compared, and it writes by temp file and rename. The record hook follows R1. probe.py has T1c. At 6372d6354: `tests/workflow` (the six poly224, identity and protocol modules) gives 65 OK; `test_poly224_pending_test_runs` gives 15 OK.

**Plants, shown red by swapping in the old hook:**

| Hook version | Result |
|---|---|
| identity @ 9a77e1087 | 8 fail: the `.git` pointer cases, `config.worktree` link and extra key, `<id>` link, `worktrees/..` |
| identity @ 2f31d44a2 | 2 fail: `config.worktree` link, extra key |
| identity @ 52803606c | 1 fails: `worktrees/..` |
| identity @ 56fc2788f | green |
| record @ 9a77e1087 and @ 2f31d44a2 | error only, because `_open_pending` does not exist yet, so those runs are not red for the right reason |

For the record hook the mutants stand in:
- dropping `O_NOFOLLOW` from the folder walk fails 4 (the `process`, `cairn` and `metrics` links, plus the hook-level `metrics` case);
- dropping it from the file open fails 2 (the pending-file link).

Each is red for its own reason.

**Missing: no test goes red when an R3 guard is removed.** Each guard below was deleted in turn and the suite stayed green:
1. **Temp file `O_EXCL|O_NOFOLLOW` → `O_CREAT|O_TRUNC`.** Load-bearing: the temp name is predictable (`.identity-<pid>.tmp`), and a pre-planted link there would be written through, outside the sandbox. **Must add:** plant `<admin>/.identity-<pid>.tmp` as a link to an outside file, run with that pid, and require the outside file byte-identical and no write.
2. **Admin `gitdir` back-link compare.** **Must add:** a back-link mismatch writes nothing. It is a verification the ruling names, and it has no pin.
3. The `realpath(cwd) == cwd` check, the `<name>` pattern, and the `CLAUDE_PROJECT_DIR` check: defense in depth over a harness-given `cwd`. Recommended plants: a `cwd` with a link component, a `cwd` whose `<name>` fails the pattern, and a mismatched `CLAUDE_PROJECT_DIR`. Each writes nothing.

**Verdict:** PASS for the code at 6372d6354. The final sha is the first one that adds plants 1 and 2, each shown red on its mutant beside the green run, with no change to `.claude/hooks/`. I check that sha by its test diff only.

## Final verdict: PASS at 9bc9027b0

Range 6372d6354..9bc9027b0 (e6cc928ce, 9bc9027b0) changes only `tests/workflow/test_poly224_worktree_identity_hook.py` and qa's plant record. `.claude/hooks/`, `scripts/` and the rest of `tests/` are unchanged. The identity module passes unplanted at 9bc9027b0. I deleted each of my five R3 guards in turn, and each fails exactly one test, for its own reason:

| Guard removed | Failing test |
|---|---|
| `realpath(cwd) == cwd` | `test_cwd_through_a_link_with_consistent_files_and_no_project_dir` |
| `<name>` pattern | `test_worktree_name_with_a_leading_dot` |
| admin `gitdir` back-link | `test_admin_gitdir_does_not_name_this_worktree` |
| temp `O_EXCL|O_NOFOLLOW` | `test_pre_planted_temp_link_leaves_the_outside_file_alone` |
| `CLAUDE_PROJECT_DIR` | `test_claude_project_dir_names_another_checkout` |

Not run, all in stage 2 with the sandbox on: `probe.py` (L and T rows, T1c included), the full suites, and T7 at this loop's teardown.

**Post-verdict 1cf6a24f3:** accepted on its diff. `.claude/hooks/`, `scripts/sandbox/` and `run_tests.py` are unchanged. It moves the three `test_poly224_*` files into `LEDGER_TESTS`, so they now also run on a PR that touches only review files; no case is dropped.
