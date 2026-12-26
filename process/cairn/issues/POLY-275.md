---
id: POLY-275
title: Baseline: time and cost per tier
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

Measure today's flow so the pilot has something to be compared with.

**Effort:** S.

## Acceptance criteria
- [x] Elapsed time to an open PR, cost, commits and CI runs are tabled for the last three Light, three Standard and three Full loops, from the loop records. — process/cairn/reviews/POLY-275/baseline.md: Loops
- [x] The share of done issues that are rulings, reviews, verdicts and per-role sub-issues is counted by a stated rule. — process/cairn/reviews/POLY-275/baseline.md: Share of coordination issues
- [ ] `/doctor` output is saved as the context baseline. — deferred to POLY-280

## Comments

### @team-lead — 2026-12-25

Started. Branch: `feature/poly-275-skills-baseline-and-review-model` (POLY-275 and POLY-276 share one branch and one PR; lead only, no teammates).

### @team-lead — 2026-12-25

`/doctor` is a command the Principal types; its output is not saved yet. Deferred to POLY-280, which needs it before the pilot's comparison. File sizes on disk stand in until then (baseline.md, Context baseline).

### @team-lead — 2026-12-25

PR opened: https://github.com/richmosko/polycarpic/pull/285. Closes when it merges.
