---
id: POLY-220d
title: Build: migration, feeds and routes
status: done
milestone: POLY-M2
parent: POLY-220
blocked_by: []
assignee: backend-lead
paths: [process/cairn/reviews/POLY-220/**, process/cairn/issues/POLY-220.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, packages/**, apps/worker/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, apps/web/openapi/**, apps/web/tests/e2e/**, infra/postgres/**, infra/backup/**, apps/web/scripts/**]
stage: execute
estimate.cost_usd: "22.00"
estimate.gate_cycles: 4
actual.cost_usd: "15.1253"
actual.tokens: 88051752
actual.gate_cycles: 8
actual.wall_clock: 232
ratio: "0.69"
labels: [bloat]
priority: null
pr: null
created: 2026-12-13
updated: 2026-12-13
---

Migration 0055 (feed ranges, the overlap guard, the map, move and end definers, the grant revoke, the backfill), the ledger and posting changes, the map route and the three new custodial-account routes, per ruling.md's who-builds-what row.