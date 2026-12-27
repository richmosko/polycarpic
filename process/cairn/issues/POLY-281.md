---
id: POLY-281
title: Tracker and hooks for single-session loops
status: backlog
milestone: POLY-S
parent: null
blocked_by: [POLY-280, POLY-292, POLY-293]
assignee: null
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-26
---

cairn's guards assume teammates. Change or retire them for a loop with one writer.

**Effort:** L.

## Acceptance criteria
- [ ] Push-time path checks, sub-issue requirements and the worktree identity hook work, or are retired by name, for a single-session loop.
- [ ] `cairn loop-stats` and cost attribution report a single-session loop correctly.
- [ ] `/start-feature`, `/finish-feature` and `/merge-pr` are folded into `work-issue` or reduced to what it calls.
- [ ] Any settings change is handed to the Principal as one command.

## Comments

### @team-lead — 2026-12-25

From the POLY-277 reviews: (1) a check that refuses a merge unless risk.py ran with --expect-head on the pull request's head and review.md names a reviewed sha; today both are prose in work-issue step 6. (2) process/STATE.md is low and is printed into every session at start; decide whether its closing edit should be read.
