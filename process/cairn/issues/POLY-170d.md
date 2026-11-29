---
id: POLY-170d
title: Hash cap tests
status: done
milestone: POLY-M1
parent: POLY-170
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/issues/POLY-170d.md, process/cairn/issues/POLY-170.md, process/cairn/reviews/POLY-170/**, tests/**, apps/web/tests/**, apps/**/*.test.ts, packages/**/*.test.ts, infra/ci/**, packages/auth/src/common-password-sites.json, apps/web/playwright.config.ts]
stage: execute
estimate.cost_usd: "10.00"
estimate.tokens: 30000000
estimate.gate_cycles: 3
actual.cost_usd: "9.7474"
actual.tokens: 60773368
actual.gate_cycles: 1
actual.wall_clock: 139
ratio: "0.97"
labels: []
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-29
---

Tests red first for every acceptance criterion, including the burst against a memory-limited container, then the gate on the built sha.