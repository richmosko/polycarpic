---
id: POLY-168d
title: Password list tests
status: done
milestone: POLY-M1
parent: POLY-168
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/issues/POLY-168d.md, process/cairn/issues/POLY-168.md, process/cairn/reviews/POLY-168/**, tests/**, apps/web/tests/**, apps/web/**/*.test.ts, packages/**/*.test.ts, infra/ci/**, apps/auth/**/*.test.ts, packages/auth/src/common-password-sites.json]
stage: execute
estimate.cost_usd: "8.00"
estimate.tokens: 2500000
estimate.gate_cycles: 1
actual.cost_usd: "4.9810"
actual.tokens: 23486778
actual.gate_cycles: 3
actual.wall_clock: 53
ratio: "0.62"
labels: [bloat]
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-29
---

Tests red first for every acceptance criterion of POLY-168, then the gate on the built sha.