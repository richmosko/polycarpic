# POLY-231 seams (builder's proposal; qa's red tests win where they differ)

## JS — `scripts/cairn/board/board-logic.js`, exported on `CairnLogic`

- `naturalIdCompare(a, b)` → -1 / 0 / 1. Digit runs compare as numbers, other runs as strings, and a prefix sorts first: `POLY-M2 < POLY-M2a < POLY-M2b < POLY-M3 < POLY-M10`; `POLY-1.2 < POLY-1.10`.
- `milestoneOrder(milestones)` → array of ids. Input: the payload's milestone records `{id, status, archived, after?, repo?}`.
  - Key 1, state group: `in-progress` 0, `planned` 1, `done` and `cancelled` 2, archived (`archived: true`, whatever its status) 3. `paused` and any other status sit with `planned`.
  - Key 2, inside a group: a milestone comes after every id in its `after` list (topological). An `after` id in another group, or unknown, is ignored. A cycle never hangs: what is left goes in natural order.
  - Key 3: ties by `naturalIdCompare`.
  - Records carrying `repo` are ordered per repo.
- `compareMilestoneIds(milestones)` → comparator `(a, b)` over bare ids, built on `milestoneOrder`: known ids in that order, unknown ids after them in natural order, `(none)` always last. The one comparator:
  - `groupByMilestone(issues, milestones)` returns `order` sorted by it;
  - `appendMilestoneOnlyLanes(order, groups, milestones, repoId)` returns `order` sorted by it, so an issue-less lane takes its place in the order rather than sitting at the bottom;
  - the new-issue select, the filter-milestone select and the list view's Milestone column use it.

## Python — new module `scripts/cairn/cairnlib/milestone_order.py`

- `natural_id_key(id)` → tuple; `milestone_order(milestones: list[dict]) -> list[str]`, the same rules as the JS. A drift pair: both sides tested on the same case list.
- `cairn check` (`lint.py`): `after:` is a list of milestone ids. Errors: a value that is not a list; an unknown id (message contains `unknown milestone in after`); a cycle (message contains `after cycle` and the ids in cycle order).
- Token chart: `/api/tokens` milestone buckets ordered by `milestone_order` instead of creation time (`tokens.py`). The on-disk tokens file sort (`backfill_tokens.py`, `otel_receiver.py`) keeps the creation-time rank: file determinism, not a display order.

## Milestone files' `after:` (from their bodies' prose)

| Milestone | after |
|---|---|
| POLY-1.1 | POLY-1.0 |
| POLY-1.2 | POLY-1.1 |
| POLY-M2a | POLY-M2 |
| POLY-M2d | POLY-M2a |
| POLY-M2b | POLY-M2d (M2d's "before POLY-M2b") |
| POLY-M3a | POLY-M3 |
| POLY-M4a | POLY-M4 |
| POLY-M6 | POLY-M1 |
| POLY-M8 | POLY-M7, POLY-M5 |
| POLY-M9 | POLY-M7 |
| POLY-M10 | POLY-M2b, POLY-M2c |
| POLY-M12 | POLY-M7 |
