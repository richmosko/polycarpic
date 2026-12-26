---
id: POLY-277
title: work-issue skill
status: in-progress
milestone: POLY-S
parent: null
blocked_by: [POLY-276]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-25
---

The loop as one skill: plan on the issue, red, green, review by tier, PR, close. It replaces the orchestration in `/start-feature`, `/finish-feature` and `/merge-pr` for a session with no teammates.

**Effort:** M.

## Acceptance criteria
- [ ] `/work-issue POLY-n` takes one issue from plan to an open, green PR in one session with no teammate spawned.
- [ ] The tier decides the steps, and the skill names which other skill it loads at each step.
- [ ] The closing commit, head-match and merge question behave as they do today.
- [ ] `SKILL.md` is under 500 lines; detail sits in `references/` and scripts.

## Comments

### @team-lead — 2026-12-25

Started. Branch: `feature/poly-277-pilot-skills` (POLY-277, POLY-278 and POLY-279 share one branch and one PR; lead only, no teammates).
