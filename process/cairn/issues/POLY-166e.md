---
id: POLY-166e
title: Build: lock in the database
status: done
milestone: POLY-M2
parent: POLY-166
blocked_by: []
assignee: backend-lead
paths: [packages/db/**, packages/tenancy/**, packages/auth/**, apps/auth/**, apps/migrate/**, infra/postgres/gate-check.sql, tests/**, process/cairn/reviews/POLY-166/**, process/cairn/issues/POLY-166.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore]
stage: execute
estimate.cost_usd: "22.00"
estimate.tokens: 60000000
estimate.gate_cycles: 3
actual.cost_usd: "3.5191"
actual.tokens: 20209892
actual.gate_cycles: 7
actual.wall_clock: 101
ratio: "0.16"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-07
updated: 2026-12-07
---

The migration that puts the lock in the database and the narrow definer for web, for POLY-166.