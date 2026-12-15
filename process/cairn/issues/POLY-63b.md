---
id: POLY-63b
title: Build: dashboard reads and search
status: done
milestone: POLY-M2
parent: POLY-63
blocked_by: []
assignee: backend-lead
paths: [packages/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, apps/web/openapi/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, .gitignore, .github/workflows/**, infra/ci/**, scripts/layers/**, process/cairn/reviews/POLY-63/**, process/cairn/issues/POLY-63.md]
stage: execute
estimate.cost_usd: "15.00"
estimate.gate_cycles: 4
actual.cost_usd: "18.6593"
actual.tokens: 50955401
actual.gate_cycles: 5
actual.wall_clock: 246
ratio: "1.24"
labels: [bloat]
priority: null
pr: null
created: 2026-12-14
updated: 2026-12-14
---

The reads the dashboard and header search need below the web layer, as the inventory lists them. Parent: POLY-63.