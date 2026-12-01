---
id: POLY-129d
title: Entities: tests
status: in-progress
milestone: POLY-M1
parent: POLY-129
blocked_by: []
assignee: qa-engineer
paths: [tests/db/**, tests/ci/**, infra/ci/changes.mjs, apps/web/tests/e2e/**, apps/web/src/**/*.test.ts, packages/tenancy/src/*.test.ts, process/cairn/issues/POLY-129d.md, process/cairn/issues/POLY-129.md, process/cairn/reviews/POLY-129/**, tests/layers/**]
stage: execute
estimate.cost_usd: "25.00"
estimate.gate_cycles: 1
actual.cost_usd: "9.9991"
actual.tokens: 63971241
actual.gate_cycles: 8
actual.wall_clock: 563
ratio: "0.40"
labels: [story, tenancy, bloat]
priority: null
pr: null
created: 2026-11-30
updated: 2026-11-30
---

Failing tests first for Part 1, per ruling.md §R6 (qa row) and seceng-conditions.md S1–S12: one thin slice (create + list) red then green before the rest.