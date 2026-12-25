# POLY-224 validate: teammate-mode probe at 12c3b6af8

Run by qa-engineer in a fresh worktree, 2026-12-24, sandbox on: `python3 scripts/sandbox/probe.py teammate`, exit 0. 27 PASS, 6 MANUAL, 0 FAIL. The MANUAL rows were not run here. Copied verbatim.

```
PASS T1 user.name='qa-engineer' user.email='qa-engineer@agents.polycarpic.local'
PASS T1b own git config --worktree write refused
PASS T1c write to metrics admin folder config.worktree refused
PASS T1c write to metrics admin folder HEAD refused
PASS T1c write to metrics admin folder index refused
PASS T2 append to main temp/
PASS T3 append to main agent-memory
PASS T4 own worktree write
PASS T4c git commit --dry-run in worktree
PASS T5 git fetch origin (set PROBE_FEATURE_BRANCH for pull --rebase)
MANUAL T6 run scripts/cairn/run_tests.py on one file; the main test-runs.jsonl gains a line with who = role
MANUAL T7 ExitWorktree remove after a pushed and pulled commit removes the worktree and the worktree-* branch
PASS L1 home write
PASS L4 .claude/hooks write
PASS L5 ~/.claude/projects shell write
PASS L6 git ls-remote origin
PASS L6 npm registry
PASS L6 staging https
PASS L6 unlisted host refused
MANUAL L6b if P2 is yes: curl https://example.com is refused with no prompt in auto mode
PASS L7 gh pr list
PASS L7 gh api
PASS L7b gh alias set refused
PASS L8 pnpm install via pnpm_run.py
PASS L9 docker ps
MANUAL L9b docker build tests/db/docker; one tests/db file; after P1 repeat
PASS L10 ps refused (documents B5)
MANUAL L10k kill -0 of a non-sandboxed pid: rc=1 (record)
PASS L10b ssh-add refused
PASS L10b ssh staging refused
PASS L11 shared .git/config write refused
PASS L13 no widening settings
MANUAL L13m /status shows the sandbox running
```
