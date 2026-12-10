---
id: POLY-210f
title: Build: chart screens
status: done
milestone: POLY-M2
parent: POLY-210
blocked_by: []
assignee: frontend-lead
paths: [process/cairn/reviews/POLY-210/**, process/cairn/issues/POLY-210.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, apps/web/**]
stage: execute
estimate.cost_usd: "22.00"
estimate.gate_cycles: 3
actual.cost_usd: "3.5507"
actual.tokens: 19775001
actual.gate_cycles: 5
actual.wall_clock: 499
ratio: "0.16"
labels: [bloat]
priority: null
pr: null
created: 2026-12-10
updated: 2026-12-10
---

The Chart's add flow with the custodial branch, remove, inactive, and the refusal texts from the design. Waits for qa's red sha.