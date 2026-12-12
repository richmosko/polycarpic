---
id: POLY-211f
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-211
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/reviews/POLY-211/**, process/cairn/issues/POLY-211.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, apps/**, packages/**, infra/postgres/**]
stage: execute
estimate.cost_usd: "22.00"
estimate.gate_cycles: 4
actual.cost_usd: "11.9062"
actual.tokens: 72767598
actual.gate_cycles: 12
actual.wall_clock: 181
ratio: "0.54"
labels: [bloat]
priority: null
pr: null
created: 2026-12-11
updated: 2026-12-11
---

The test seam first, red tests from the ruling, the gate, and the acceptance criteria ticked with their proving tests.