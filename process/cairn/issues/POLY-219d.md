---
id: POLY-219d
title: Build: migration, ledger and route
status: done
milestone: POLY-M2
parent: POLY-219
blocked_by: []
assignee: backend-lead
paths: [process/cairn/reviews/POLY-219/**, process/cairn/issues/POLY-219.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, packages/**, apps/worker/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, apps/web/openapi/**, apps/web/tests/e2e/**, infra/postgres/**, infra/backup/**, apps/web/scripts/**]
stage: execute
estimate.cost_usd: "22.00"
estimate.gate_cycles: 8
actual.cost_usd: "7.5648"
actual.tokens: 22159944
actual.gate_cycles: 2
actual.wall_clock: 60
ratio: "0.34"
labels: []
priority: null
pr: null
created: 2026-12-13
updated: 2026-12-13
---

Migration 0056, correctImportEntry, the correct route's import case and the Posted reads for POLY-219, per ruling.md §2 to §5.