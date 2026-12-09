---
id: POLY-194d
title: Build: migrations, unlink job and routes
status: done
milestone: POLY-M2
parent: POLY-194
blocked_by: []
assignee: backend-lead
paths: [packages/db/**, packages/import/**, packages/tenancy/**, packages/ledger/**, apps/worker/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, infra/postgres/**, infra/backup/**, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, process/cairn/reviews/POLY-194/**, process/cairn/issues/POLY-194.md, apps/web/openapi/**]
stage: execute
estimate.cost_usd: "45.00"
estimate.gate_cycles: 4
actual.cost_usd: "5.5062"
actual.tokens: 35399444
actual.gate_cycles: 8
actual.wall_clock: 80
ratio: "0.12"
labels: [bloat]
priority: null
pr: null
created: 2026-12-09
updated: 2026-12-09
---

Backend build per ruling.md §8: migrations 0045 and 0046, unlink and finish definers, the connection_revoke worker job, the connections routes.