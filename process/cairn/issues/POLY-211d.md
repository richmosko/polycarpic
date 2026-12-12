---
id: POLY-211d
title: Build: routes and ledger
status: done
milestone: POLY-M2
parent: POLY-211
blocked_by: []
assignee: backend-lead
paths: [process/cairn/reviews/POLY-211/**, process/cairn/issues/POLY-211.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, packages/**, apps/worker/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, apps/web/openapi/**, apps/web/tests/e2e/**, infra/postgres/**, infra/backup/**]
stage: execute
estimate.cost_usd: "18.00"
estimate.gate_cycles: 4
actual.cost_usd: "7.6030"
actual.tokens: 44711318
actual.gate_cycles: 4
actual.wall_clock: 164
ratio: "0.42"
labels: []
priority: null
pr: null
created: 2026-12-11
updated: 2026-12-11
---

The write route onto the journal, the opening-balance path, correction, and any migration the ruling names.