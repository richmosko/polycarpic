---
id: POLY-231
title: Board: milestone lane order
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: frontend-lead
labels: [tooling, cairn]
priority: P2
pr: null
created: 2026-12-15
updated: 2026-12-20
---

The board orders milestone lanes by a plain string sort of their ids, so `POLY-M10` to `POLY-M12` show before `POLY-M2`, done milestones sit among planned ones, and nothing reflects which milestone comes after which. Reported by the Principal on 2026-12-15.

## Context

What the code does today:
- `groupByMilestone` (`scripts/cairn/board/board-logic.js`) ends with `order.sort()`: lexicographic on the id.
- `appendMilestoneOnlyLanes` (same file) appends lanes that hold no issue after those, in the payload's array order, then moves `(none)` last. So a milestone with no issue under the current filter lands below every milestone that has one, whatever its id.
- The new-issue milestone select (`board.js`, `populateSelect("new-issue-milestone", ...)`) uses the same plain `.sort()`.
- A milestone file has no field for what it comes after. Its frontmatter is `id`, `name`, `kind`, `major`, `status`, `target_tag`, `ga`; the run order is prose in the body ("Runs after POLY-M2").
- The token chart already orders milestones another way, by creation time of the file (`milestone_rank_map`), so two orders exist.

Order the Principal asked for, as three keys:
1. Done-ness and archive state.
2. Projected dependency (M3 after M2 after M1).
3. A correct alphanumeric order of the id (M2, M2a, M2b, M3, ... M10).

## Acceptance criteria
- [ ] One comparison function orders milestones everywhere the board lists them (lanes, with or without issues; the new-issue select; the list view), and a grep shows no second copy.
- [ ] Key 1: lanes are grouped by state. The Principal's words were "by doneness & archive state (lowest sort rank) first"; confirm with them before building whether done and archived milestones go to the top or to the bottom of the board (the lead's reading: in-progress first, then planned, then done, then archived).
- [ ] Key 2: a milestone can name the milestones it comes after in a frontmatter field; `cairn check` refuses an unknown id and a cycle; the board places a milestone after everything it names. The existing milestone files get the field from their bodies' "Runs after" prose.
- [ ] Key 3: ties fall back to a natural order of the id, so `POLY-M2` < `POLY-M2a` < `POLY-M3` < `POLY-M10`, and `POLY-1.2` < `POLY-1.10`.
- [ ] `(none)` stays last.
- [ ] TRACKER states the order. Decide and state whether the token chart keeps creation-time order or takes this one.
- [ ] Tests in `scripts/cairn/tests/js/` cover the three keys with this repo's real ids, red on today's code.

## Notes
- Tier: Standard (board client plus a new tracker field and lint), architect as the one reviewer.
- cairn came from `project_template`; the fix is a candidate to send upstream.

## Comments

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-231-board-milestone-lane-order`.

### @team-lead — 2026-12-20

Plan (Standard tier; this stands in for the ruling). Confirmed by the Principal 2026-12-20.

Roster: qa-engineer (POLY-231a: red tests, then validate), frontend-lead (POLY-231b: the build), architect (POLY-231c: one review of one sha).

Decided:
1. Key 1, state groups from the top of the board down: in-progress, planned, done, archived. `(none)` stays last.
2. Key 2: a milestone file may carry a frontmatter field `after:`, a list of the milestone ids it comes after. `cairn check` refuses an unknown id and a cycle. Inside its state group a milestone sorts after everything it names.
3. Key 3: ties fall back to a natural order of the id.
4. The token chart takes this same order, so the board has one order. TRACKER states it.
5. The existing milestone files get `after:` from their bodies' "Runs after" prose.

Not decided here, the builder and qa settle it and the architect reviews the choice: the function's name and home, and how the Python side (`cairn check`, the chart) and the board's JavaScript share or mirror the order.

Order of work: qa pushes the red tests first; no build push before qa's red sha.

### @team-lead — 2026-12-20

Lead decision on the boundary failure at 3f152e79d (test_cairn_test_boundary): qa's and the builder's paths now include `infra/ci/**`, and qa lists test_milestone_order.py in `infra/ci/anchor.mjs`. The test that reads the real milestone files checks properties, not a snapshot: every `after:` id resolves, there is no cycle, and the computed order honours every `after:` and the state groups. The values the migration wrote (the architect's R3 pin) are checked once at Validate and recorded in the verdict. Reason: the roadmap is regrouped often, and a pinned copy of it would go red on every edit of a milestone file.
