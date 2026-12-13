---
id: POLY-216d
title: Build: migration, ledger and routes
status: done
milestone: POLY-M2
parent: POLY-216
blocked_by: []
assignee: backend-lead
paths: [process/cairn/reviews/POLY-216/**, process/cairn/issues/POLY-216.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, packages/**, apps/worker/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, apps/web/openapi/**, apps/web/tests/e2e/**, infra/postgres/**, infra/backup/**, apps/web/scripts/**]
stage: execute
estimate.cost_usd: "20.00"
estimate.gate_cycles: 4
actual.cost_usd: "12.0437"
actual.tokens: 63157845
actual.gate_cycles: 14
actual.wall_clock: 587
ratio: "0.60"
labels: [bloat]
priority: null
pr: null
created: 2026-12-12
updated: 2026-12-13
---

Migration 0054 (the marked-entry CHECK, the four revokes, the 3200 seed, the replaced functions), the ledger's adjustment and linked opening, the routes and the duplicates read, per ruling.md §7 and Addendum 1.