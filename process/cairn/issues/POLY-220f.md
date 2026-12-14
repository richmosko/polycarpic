---
id: POLY-220f
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-220
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/reviews/POLY-220/**, process/cairn/issues/POLY-220.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, apps/**, packages/**, infra/postgres/**, infra/backup/**]
stage: execute
estimate.cost_usd: "30.00"
estimate.gate_cycles: 4
actual.cost_usd: "30.8219"
actual.tokens: 197400148
actual.gate_cycles: 30
actual.wall_clock: 358
ratio: "1.03"
labels: [bloat]
priority: null
pr: null
created: 2026-12-13
updated: 2026-12-13
---

The test seam first, then ruling §8 red first (each security test shown red on its plant), the backfill over planted rows, the gate run, the closing runs and the acceptance criteria.