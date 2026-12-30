---
id: POLY-282
title: Domain skills from the agent files
status: backlog
milestone: POLY-S
parent: null
blocked_by: [POLY-280, POLY-292, POLY-293]
assignee: null
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-30
---

The domain half of each agent file becomes a skill, written when a pilot or later issue shows the gap, never all at once: architecture, backend, frontend, ui, deploy and verify (staging read-back, `install.sh`), scope-check.

**Effort:** L.

## Acceptance criteria
- [ ] Each skill has a trigger description, a Gotchas section, and only rules with a recorded failure behind them.
- [ ] Each skill is used on at least one real issue before it counts as done.
- [ ] Staging read-back and the e2e run are scripts the verify skill runs.

## Comments

### @team-lead — 2026-12-28

First slice is POLY-299: the `backend` skill, from the gaps POLY-290 and POLY-294 recorded. Still to come as gaps show: architecture, frontend, ui, deploy and verify, scope-check.

### @team-lead — 2026-12-30

2026-12-30: the architecture skill (POLY-311) had its first real use on POLY-313, a migration. By the Principal's choice of the same day (option A), the scope-check skill is moved out of this issue to POLY-312, to be written with the release sections at the next milestone opening. Still open here: the "ui" and "deploy" skills the body names were never written as their own skills, and no skill covers the `infra/` files.
