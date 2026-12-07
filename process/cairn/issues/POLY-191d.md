---
id: POLY-191d
title: Build: migrations, posting and routes
status: done
milestone: POLY-M2
parent: POLY-191
blocked_by: []
assignee: backend-lead
paths: [packages/db/migrations/0039_posting_tables.sql, packages/db/migrations/0040_posting_rules.sql, packages/db/migrations/meta/**, packages/db/src/schema/posting.ts, packages/db/src/schema/import.ts, packages/db/src/schema/index.ts, packages/db/sql/definers.json, infra/postgres/gate-check.sql, packages/ledger/src/**, packages/posting/**, packages/import/src/**, layers.json, scripts/layers/**, eslint.config.js, apps/web/src/routes/api/v1/entities/[[]id]/drafts/**, apps/web/src/routes/api/v1/entities/[[]id]/rules/**, apps/web/src/routes/api/v1/entities/*/drafts/**, apps/web/src/routes/api/v1/entities/*/rules/**, apps/web/src/lib/api/registry.ts, apps/web/src/lib/api/schemas.ts, apps/web/openapi/**, apps/web/src/lib/server/rate-limit.ts, apps/web/src/lib/server/rate-limit.test.ts, tests/db/**, tests/layers/**, process/cairn/reviews/POLY-191/**, process/cairn/issues/POLY-191.md, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, apps/*/package.json, packages/*/package.json, .gitignore, apps/web/src/lib/api/**, packages/db/src/schema/ledger.ts, packages/config/log.schema.json]
stage: execute
estimate.cost_usd: "60.00"
estimate.gate_cycles: 4
actual.cost_usd: "10.8962"
actual.tokens: 51421541
actual.gate_cycles: 7
actual.wall_clock: 441
ratio: "0.18"
labels: [ledger, db, bloat]
priority: P1
pr: null
created: 2026-12-06
updated: 2026-12-06
---

Sub-issue of POLY-191. Scope: process/cairn/reviews/POLY-191/architect-ruling.md §10 and seceng-conditions.md.

## Acceptance criteria

- [ ] Migrations 0039 and 0040, the ledger reads, packages/posting and the four routes are built to the ruling, green on qa's red tests.