---
id: POLY-88d
title: Providers tests
status: done
milestone: POLY-M1
parent: POLY-88
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/issues/POLY-88.md, process/cairn/reviews/POLY-88/**, process/cairn/issues/POLY-88d.md, tests/**, apps/web/tests/**, apps/web/**/*.test.ts, infra/ci/**, packages/**/*.test.ts]
stage: execute
estimate.cost_usd: "14.00"
estimate.gate_cycles: 3
actual.cost_usd: "27.3575"
actual.tokens: 202428535
actual.gate_cycles: 8
actual.wall_clock: 212
ratio: "1.95"
labels: [bloat]
priority: null
pr: null
created: 2026-11-28
updated: 2026-11-28
---

Failing tests for POLY-88 from the ruling and seceng's conditions, each refusal asserting its code and message with a positive case; the build-green gate and the mutant table.