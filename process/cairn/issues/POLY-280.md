---
id: POLY-280
title: Pilot: three issues, then go or stop
status: done
milestone: POLY-S
parent: null
blocked_by: [POLY-275, POLY-277, POLY-278, POLY-279]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/292
created: 2026-12-25
updated: 2026-12-26
---

Run three real issues under the new loop and compare with the baseline. Proposed: POLY-255 (box measurement), the POLY-257, 259, 263 group (Standard) and POLY-251 (security).

**Effort:** M.

## Acceptance criteria
- [x] Each pilot issue records elapsed time, cost, commits, CI runs and the Principal's touchpoints. — process/cairn/reviews/POLY-280/pilot.md: What ran; the pilot record comment on each issue
- [x] Review findings and any fault found after merge are listed beside the baseline's. — pilot.md: Review findings (the baseline counted none per loop, stated there); Faults found after merge (none known; under a day old)
- [x] The comparison goes to the Principal with a recommendation: convert, convert in part, or stop. — pilot.md: Recommendation and decision
- [x] The decision is in DECISIONS. — process/DECISIONS.md: 2026-12-27, Convert fully to the single-session skills flow

## Comments

### @team-lead — 2026-12-25

Carried from POLY-275: save the Principal's `/doctor` output to process/cairn/reviews/POLY-275/ before the comparison.

### @team-lead — 2026-12-25

Carried from POLY-277: criterion 1 (`/work-issue POLY-n` takes one issue from plan to an open, green PR in one session with no teammate) is proven by the first pilot issue.

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/292. Closes when it merges. Decision: convert fully, with POLY-292 and POLY-293 first.
