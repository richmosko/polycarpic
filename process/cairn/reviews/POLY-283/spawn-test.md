# POLY-283: spawn test of a thin agent file

Run 2026-12-31 in a fresh headless session (`claude -p … --allowedTools Agent Skill`), which spawned `backend-lead` from the thin file. A session started before the files changed still holds the old definitions, so the test cannot run inside it.

| Question | Result |
|---|---|
| The body the agent starts with | the thin one: "Backup role: the one-session loop (`work-issue`) does not spawn you." |
| The `backend` skill text is in context at start | yes: it quoted the first heading and the first Gotchas line, which match `.claude/skills/backend/SKILL.md` |
| Tools | Read, Write, Edit, Bash, Skill |
| A Skill tool call for `backend` | worked |

Not tested: the edit guard on a live edit. Its settings lines are not in place (POLY-285), and it counts only a Skill tool call in the skill-use log, so each thin file tells the agent to make that call before its first edit. Only `backend-lead` was spawned; the other eight files differ in name, skill and model alone.
