---
id: POLY-169e
title: Passkey: database and sign-in service
status: in-progress
milestone: POLY-M1
parent: POLY-169
blocked_by: []
assignee: backend-lead
paths: [process/cairn/issues/POLY-169e.md, packages/db/migrations/0027_*.sql, packages/db/migrations/meta/**, packages/db/src/schema/second-step.ts, packages/db/src/schema/auth.ts, packages/db/sql/definers.json, packages/tenancy/permission-matrix.json, packages/auth/src/options.ts, packages/auth/src/route-policy.ts, packages/auth/src/anchor.ts, packages/auth/src/reauth.ts, packages/auth/src/passkey-sign-in.ts, packages/auth/src/cookie-lifetime.ts, packages/auth/src/handler.ts, packages/auth/src/routing-pool.ts, packages/auth/src/web/second-step.ts, packages/config/log.schema.json, packages/mail/src/templates.ts, packages/tenancy/src/operator-reset.ts, apps/worker/src/cli/user-reset-mfa.ts, infra/postgres/gate-check.sql, layers.json]
stage: execute
estimate.cost_usd: "45.00"
estimate.gate_cycles: 4
labels: [auth, security]
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-29
---

Slices 1 and 2 of ruling R2: migration 0027 and the sign-in service, built against qa's tests.