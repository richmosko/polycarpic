---
id: POLY-210g
title: Validate: red tests and gate
status: todo
milestone: POLY-M2
parent: POLY-210
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/reviews/POLY-210/**, process/cairn/issues/POLY-210.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, apps/**, packages/**, infra/postgres/**]
stage: execute
estimate.cost_usd: "25.00"
estimate.gate_cycles: 4
labels: []
priority: null
pr: null
created: 2026-12-10
updated: 2026-12-10
---

Red tests from the ruling's texts (each refusal asserts SQLSTATE and message, each guard has a positive case), criteria mapped to tests at the start, the whole e2e suite at the first gate, and the gate.