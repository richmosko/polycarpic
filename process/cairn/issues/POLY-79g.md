---
id: POLY-79g
title: Tooling: tracker write path
status: done
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: implementation-lead
paths: [scripts/cairn/cairnlib/store.py, scripts/cairn/cairnlib/records.py, scripts/cairn/cairnlib/cli.py, scripts/cairn/cairnlib/lint.py, scripts/cairn/cairnlib/estimate.py, scripts/cairn/cairnlib/flow.py, scripts/cairn/cairnlib/server.py, scripts/cairn/worktree_root.py, process/cairn/issues/POLY-79g.md]
stage: execute
estimate.cost_usd: "14.00"
estimate.gate_cycles: 2
actual.cost_usd: "2.4530"
actual.tokens: 12604411
actual.gate_cycles: 3
actual.wall_clock: 59
ratio: "0.18"
labels: [tooling, bloat]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

Issue creation and the done-flip refused in a linked worktree, the duplicate-ID warning, priority checked at creation, and the close-cost under-count.

## Acceptance criteria

- [ ] `cairn new` and the board's create refuse when the data dir is in a linked worktree.
- [ ] `cairn check` and `cairn new` warn on one ID held by two branches.
- [ ] Every path that writes status done refuses when the data dir is in a linked worktree.
- [ ] `cairn new --priority high` is refused at creation.
- [ ] The close-cost under-count has a measured cause and a fix, or is recorded as unexplained.

## Comments

### @team-lead — 2026-12-02

Measured by the lead on 2026-12-02 for the close-cost item, from `process/cairn/metrics/token-usage.jsonl` (main checkout's metrics worktree):
- Every record's `role` is a plain role name; no suffixed role appears in the file. So the under-count is not a role-suffix mismatch (the inventory's hypothesis).
- Every record's `issue` for these loops is the parent (`POLY-137`, `POLY-138`); no record carries a sub-issue ID.
- `POLY-137` has no `ux-designer` records at all, and POLY-137g (assignee ux-designer) closed with no cost. `POLY-138` has 1.7 M `ux-designer` tokens. The two loops ran in parallel, so that teammate's tokens were probably filed under the other loop's issue (not shown; the receiver's issue attribution was not read).
- POLY-138a (architect) closed at $0.84 while `POLY-138` holds 35.6 M architect tokens; the close window was not checked.
Next step for the builder: read how the receiver picks `issue` for a teammate session (the lead's branch, or the teammate's worktree branch), and how `cairn close` bounds its window, before any fix.
