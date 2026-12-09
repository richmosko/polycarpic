---
id: POLY-110e
title: Build: export in db, ledger, API
status: done
milestone: POLY-M2
parent: POLY-110
blocked_by: []
assignee: backend-lead
paths: [packages/db/**, packages/ledger/**, packages/tenancy/**, packages/mail/**, apps/worker/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, apps/web/openapi/**, infra/postgres/gate-check.sql, infra/backup/**, scripts/layers/**, tests/**, process/cairn/reviews/POLY-110/**, process/cairn/issues/POLY-110.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore]
stage: execute
estimate.cost_usd: "32.00"
estimate.tokens: 85000000
estimate.gate_cycles: 3
actual.cost_usd: "11.6898"
actual.tokens: 72899864
actual.gate_cycles: 6
actual.wall_clock: 151
ratio: "0.37"
labels: [bloat]
priority: P1
pr: null
created: 2026-12-08
updated: 2026-12-09
---

Migration 0044, the ledger export module, both API routes, the owners' mail and the drill's trigger list, per the ruling's R10 row for backend-lead.