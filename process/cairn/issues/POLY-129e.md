---
id: POLY-129e
title: Entities: database and API
status: done
milestone: POLY-M1
parent: POLY-129
blocked_by: []
assignee: backend-lead
paths: [packages/db/migrations/**, packages/db/sql/**, packages/tenancy/**, packages/auth/src/web.ts, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/scripts/**, apps/web/openapi.json, apps/web/src/hooks.server.ts, apps/web/package.json, pnpm-lock.yaml, infra/ci/generated.json, eslint.config.js, process/cairn/issues/POLY-129e.md, process/cairn/reviews/POLY-129/**, infra/postgres/gate-check.sql, apps/web/openapi/**, pnpm-workspace.yaml]
stage: execute
estimate.cost_usd: "25.00"
estimate.gate_cycles: 1
actual.cost_usd: "4.7022"
actual.tokens: 25148037
actual.gate_cycles: 6
actual.wall_clock: 534
ratio: "0.19"
labels: [story, tenancy, bloat]
priority: null
pr: null
created: 2026-11-30
updated: 2026-11-30
---

Migration 0029, packages/tenancy commands, session wrappers, /api/v1 routes, registry and openapi.json, per ruling.md §R1–R3, R6 (backend row) and seceng-conditions.md.