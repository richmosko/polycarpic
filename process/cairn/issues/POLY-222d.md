---
id: POLY-222d
title: Build: migration 0057, ledger, posting and route
status: done
milestone: POLY-M2
parent: POLY-222
blocked_by: []
assignee: backend-lead
paths: [packages/db/**, packages/ledger/**, packages/posting/**, packages/config/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, apps/web/openapi/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, .gitignore, process/cairn/reviews/POLY-222/**, .github/workflows/**, infra/ci/**, scripts/layers/**, process/cairn/issues/POLY-222.md, infra/postgres/gate-check.sql]
stage: execute
estimate.cost_usd: "18.00"
estimate.gate_cycles: 6
actual.cost_usd: "9.6442"
actual.tokens: 30860274
actual.gate_cycles: 4
actual.wall_clock: 518
ratio: "0.54"
labels: []
priority: null
pr: null
created: 2026-12-14
updated: 2026-12-14
---

Ruling §2 to §5 and §6's backend row: migration 0057 (partial key, X5 narrowed, the mover), pairBankLines, ungroupImportEntry, ungroupEntry, the route, the sibling read and ungroupable.