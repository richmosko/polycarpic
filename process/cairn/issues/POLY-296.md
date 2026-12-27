---
id: POLY-296
title: Merge gate as a script
status: backlog
milestone: POLY-S
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-26
updated: 2026-12-26
---

From POLY-277's reviews, carried on POLY-281 and split out of it. `/work-issue` step 6 is prose: the state is CLEAN, `risk.py` ran on the pull request's own head, the origin issue reads done, `review.md` names a reviewed sha, and every read's sha is the head or everything since is low.

**Effort:** M.

## Acceptance criteria
- [ ] A script answers `merge`, `ask` or `refused` for a pull request number from those facts, read live; a traceback or exit 2 is a refusal.
- [ ] `review.md` has one fixed place for each reviewer's reviewed sha, and the script reads it; two reviewers, two shas.
- [ ] Decide whether the closing edit to `process/STATE.md` (low, and printed into every session at start) is checked: the default to judge is that the script refuses a STATE change outside the Active Feature block.
- [ ] `/work-issue` step 6 runs the script; tests and planted faults.