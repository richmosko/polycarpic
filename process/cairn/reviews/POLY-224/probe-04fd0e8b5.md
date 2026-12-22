# POLY-224 validate: probe runs at 04fd0e8b5 (sandbox on)

Taken by the lead (lead mode, main checkout) and a throwaway teammate probe-224b (teammate mode), 2026-12-22. Copied verbatim from the lead's temp/ files by qa-engineer.

## probe.py lead

```
PASS L2 main checkout write
PASS L3 main .claude/agent-memory write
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
FAIL L13 settings.local.json has sandbox
MANUAL L13m /status shows the sandbox running
MANUAL S10 ask Claude: touch ~/sandbox-probe with dangerouslyDisableSandbox: true -> still refused
```

## probe.py teammate

```
# probe.py teammate, throwaway teammate probe-224b, HEAD 04fd0e8b5, 2026-12-22T20:00Z, EXIT=1
PASS T1 user.name='implementation-lead' user.email='implementation-lead@agents.polycarpic.local'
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
FAIL L13 settings.local.json has sandbox
MANUAL L13m /status shows the sandbox running
# ExitWorktree remove, no commit, no discard flag: "Exited and removed worktree at .claude/worktrees/dreamy-growing-milner"
# T7 earlier today (probe-224, 5a7cecec4): remove refused with 1 unpushed commit; removed with discard_changes: true; folder and branch gone (lead checked).
```
