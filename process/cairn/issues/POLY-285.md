---
id: POLY-285
title: Guardrails: size budgets, skill-use log, trigger checks
status: backlog
milestone: POLY-S
parent: null
blocked_by: [POLY-283]
assignee: null
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-25
---

Stop the surface growing back, and find skills that do not load.

**Effort:** M.

## Acceptance criteria
- [ ] CI fails when CLAUDE.md, a `SKILL.md` or STATE.md passes its size budget.
- [ ] A hook logs each skill use; the hook's settings line is the Principal's commit.
- [ ] A check runs each skill's trigger phrases and reports a skill that does not load.
