---
id: POLY-187a
title: Follow-ups 3: test rows
status: done
milestone: POLY-D
parent: POLY-187
blocked_by: []
assignee: qa-engineer
paths: [packages/**, apps/**, tests/**, scripts/cairn/tests/**, package.json, pnpm-lock.yaml, process/cairn/reviews/POLY-187/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "12.00"
estimate.gate_cycles: 1
actual.cost_usd: "1.8692"
actual.tokens: 3167239
actual.gate_cycles: 2
actual.wall_clock: 59
ratio: "0.16"
labels: [bloat]
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The test-file rows of POLY-187's cut scope: 2, 13, 14 (sweep only), 15, 18, 24, 30, 42.

## Acceptance criteria
- [x] Each row is done with its proof named on POLY-187, or reported back with the reason it could not be.