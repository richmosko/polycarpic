---
id: POLY-110d
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-110
blocked_by: []
assignee: qa-engineer
paths: [packages/db/**, packages/ledger/**, packages/tenancy/**, packages/mail/**, apps/web/**, apps/worker/**, infra/ci/**, infra/postgres/gate-check.sql, .github/workflows/**, scripts/layers/**, tests/**, process/cairn/reviews/POLY-110/**, process/cairn/issues/POLY-110.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore]
stage: review
estimate.cost_usd: "30.00"
estimate.tokens: 90000000
estimate.gate_cycles: 4
actual.cost_usd: "16.7096"
actual.tokens: 102264251
actual.gate_cycles: 15
actual.wall_clock: 219
ratio: "0.56"
labels: [bloat]
priority: P1
pr: null
created: 2026-12-08
updated: 2026-12-09
---

qa's test seam, red tests, measurements and gate for POLY-110, from the ruling's R9, seceng's red-first table and the wrong-build list.