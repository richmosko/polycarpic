---
id: POLY-166d
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-166
blocked_by: []
assignee: qa-engineer
paths: [packages/db/**, packages/tenancy/**, packages/auth/**, apps/web/**, apps/auth/**, infra/ci/**, infra/postgres/gate-check.sql, .github/workflows/**, scripts/layers/**, tests/**, process/cairn/reviews/POLY-166/**, process/cairn/issues/POLY-166.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore, scripts/print-pdf.mjs, scripts/cairn/tests/**, scripts/export-pdf.sh]
stage: review
estimate.cost_usd: "30.00"
estimate.tokens: 90000000
estimate.gate_cycles: 4
actual.cost_usd: "12.7707"
actual.tokens: 60944662
actual.gate_cycles: 16
actual.wall_clock: 183
ratio: "0.43"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-07
updated: 2026-12-08
---

qa's failing tests first, the mutants, and the gate record, for POLY-166.