# POLY-224 validate: lead-mode probe at 3b5505489 (L13 rerun)

Taken by the lead after the Principal deleted `.claude/settings.local.json`. Copied verbatim by qa-engineer.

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
PASS L13 no widening settings
MANUAL L13m /status shows the sandbox running
MANUAL S10 ask Claude: touch ~/sandbox-probe with dangerouslyDisableSandbox: true -> still refused
```
