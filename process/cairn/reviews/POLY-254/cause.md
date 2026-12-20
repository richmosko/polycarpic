# POLY-254 cause: why a teammate's Write to the main checkout's agent-memory is refused

**Cause: the harness, not this repo.** Claude Code's file tools (Write/Edit) pin a session that entered a worktree (`EnterWorktree`) to that worktree. A path under the main checkout is refused with the verbatim message: "This session is isolated in the worktree <path>. Edit the worktree copy of this file instead of the shared-checkout path."

**Trial (2026-12-20, implementation-lead-254, after `EnterWorktree`):** Write to `/Users/mosko/Projects/polycarpic/.claude/agent-memory/implementation-lead/zz_trial_254.md` returned that error; no file was created. The guard is per path, not per folder: it refuses any main-checkout path, so it is not a rule about `agent-memory`.

**Not in this repo (checked):**
- `.claude/settings.json` has no deny rule, no `additionalDirectories`, and its PreToolUse hooks match only `SendMessage` and `Bash` (`.claude/hooks/message_cap.py`, `test_run_guard.py`); none matches Write/Edit.
- `.claude/settings.local.json` does not exist; `~/.claude/settings.json` sets `defaultMode: auto` with no path rule on `.claude/`.
- `.gitignore:15` (`**/.claude/agent-memory/`) only makes the worktree copy untracked; it refuses nothing.

**Since when:** the repo side is unchanged since the initial commit `db906a006` (2026-09-23), which already carried the worktree protocol and `worktree.baseRef`; the fail-closed protocol landed in `7b0adad11` (POLY-5, 2026-09-23). The refusal comes with the harness's worktree isolation for sessions that call `EnterWorktree`; the harness version that added it is not recorded here (unmeasured). Teammates were refused first on a loop where they were spawned into worktrees under that protocol (POLY-253, 2026-12-18).

**Shell disagreement (from POLY-224):** the isolation guard covers the file tools only; a Bash `echo >>` to the same path is not checked. That half is POLY-224's (sandbox).

**Consequence:** no repo setting can allow the shared path without weakening the isolation (and `.claude/settings.json` is out of scope here). Route (a) stands: write in the worktree copy, the lead carries it at teardown.
