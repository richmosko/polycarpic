---
id: POLY-283
title: Roster retired, workflow text trimmed
status: backlog
milestone: POLY-S
parent: null
blocked_by: [POLY-281, POLY-282, POLY-292, POLY-293]
assignee: null
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-26
---

Remove what the new loop no longer uses.

**Effort:** M.

## Acceptance criteria
- [ ] The agent files are deleted except the reviewer and `mcp-broker`.
- [ ] CLAUDE.md, the team-lead role file and WORKFLOW.md describe the new loop only, within stated size budgets.
- [ ] Team mode is switched off by the Principal's own commit.
- [ ] `/doctor` is compared with the POLY-275 baseline.

## Comments

### @team-lead — 2026-12-26

From POLY-293's review: `.claude/agent-memory/seceng/` holds about forty files of the security role's review memory (local, not tracked). The `security-read` skill does not carry them. Before the roster is retired, read them and move what is still true into `security-read` or a `risk-review` checklist; the same goes for each other role's agent memory and its skill.
