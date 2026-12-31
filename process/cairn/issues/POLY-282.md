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

### @team-lead — 2026-12-30

POLY-314 adds the `design` skill (the Principal's word, 2026-12-30: look and feel is its own skill, not part of `frontend`). Owed here: its first use on a real screen issue, and a note of whether it changed what was built. The deploy and infra skill is still open.

### @team-lead — 2026-12-30

POLY-315 adds the `infra` skill (deploy and infra as one), first used on the restore-log pin from POLY-245. Left on this issue after it: the `design` skill's first use on a real screen issue, and the check that the browser-test run is a script the verify skill runs (`.claude/skills/verify/scripts/e2e_run.sh` exists).
