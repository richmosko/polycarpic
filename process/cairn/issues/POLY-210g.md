---
id: POLY-210g
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-210
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/reviews/POLY-210/**, process/cairn/issues/POLY-210.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, apps/**, packages/**, infra/postgres/**]
stage: execute
estimate.cost_usd: "25.00"
estimate.gate_cycles: 4
actual.cost_usd: "17.4537"
actual.tokens: 109145876
actual.gate_cycles: 9
actual.wall_clock: 531
ratio: "0.70"
labels: [bloat]
priority: null
pr: null
created: 2026-12-10
updated: 2026-12-10
---

Red tests from the ruling's texts (each refusal asserts SQLSTATE and message, each guard has a positive case), criteria mapped to tests at the start, the whole e2e suite at the first gate, and the gate.