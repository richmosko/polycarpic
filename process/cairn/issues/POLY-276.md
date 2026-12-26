---
id: POLY-276
title: Review model and tier routing decided
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/285
created: 2026-12-25
updated: 2026-12-25
---

The one decision the rest depends on: what replaces a separate qa and seceng context, and on which changes. The Principal decides; the lead brings options with the POLY-269 evidence (a separate context found two surviving faults).

**Effort:** S.

## Acceptance criteria
- [x] DECISIONS records which paths always get a fresh-context reviewer and which may be self-reviewed. — process/DECISIONS.md: 2026-12-25 — POLY-276, rule (1)
- [x] DECISIONS records who may merge on green and what still needs the Principal's word. — process/DECISIONS.md: 2026-12-25 — POLY-276, rule (2)
- [x] The rule for moving a failing checklist item into a script or CI check is stated. — process/DECISIONS.md: 2026-12-25 — POLY-276, rule (3)

## Comments

### @team-lead — 2026-12-25

Started. Branch: `feature/poly-275-skills-baseline-and-review-model` (POLY-275 and POLY-276 share one branch and one PR; lead only, no teammates).

### @team-lead — 2026-12-25

PR opened: https://github.com/richmosko/polycarpic/pull/285. Closes when it merges.
