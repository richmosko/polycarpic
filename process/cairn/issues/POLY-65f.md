---
id: POLY-65f
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-65
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/reviews/POLY-65/**, process/cairn/issues/POLY-65.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, apps/**, packages/**, infra/postgres/**]
stage: execute
estimate.cost_usd: "30.00"
estimate.gate_cycles: 4
actual.cost_usd: "21.3916"
actual.tokens: 137730241
actual.gate_cycles: 18
actual.wall_clock: 248
ratio: "0.71"
labels: [bloat]
priority: null
pr: null
created: 2026-12-09
updated: 2026-12-10
---

Seam first, then red tests per the ruling and the security conditions; build-green check; criteria ticked.