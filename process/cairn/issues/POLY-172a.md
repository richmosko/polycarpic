---
id: POLY-172a
title: Experiments check: test and verdict
status: done
milestone: POLY-D
parent: POLY-172
blocked_by: []
assignee: qa-engineer
paths: [tests/ci/**, process/cairn/issues/POLY-172.md, process/cairn/issues/POLY-172a.md, process/cairn/reviews/POLY-172/**]
stage: execute
estimate.cost_usd: "5.00"
estimate.gate_cycles: 1
actual.cost_usd: "0.4933"
actual.tokens: 959562
actual.gate_cycles: 2
actual.wall_clock: 6
ratio: "0.10"
labels: [infra, process, bloat]
priority: null
pr: null
created: 2026-11-30
updated: 2026-11-30
---

qa writes the failing test for the CI check that refuses tracked experiment directories (red while `spikes/` and `prototype/` exist), then gives the verdict on the built head and ticks the parent's criteria.