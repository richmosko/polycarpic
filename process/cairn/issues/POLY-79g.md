---
id: POLY-79g
title: Tooling: tracker write path
status: todo
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: implementation-lead
paths: [scripts/cairn/cairnlib/store.py, scripts/cairn/cairnlib/records.py, scripts/cairn/cairnlib/cli.py, scripts/cairn/cairnlib/lint.py, scripts/cairn/cairnlib/estimate.py, scripts/cairn/cairnlib/flow.py, scripts/cairn/worktree_root.py, process/cairn/issues/POLY-79g.md]
stage: execute
estimate.cost_usd: "14.00"
estimate.gate_cycles: 2
labels: [tooling]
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