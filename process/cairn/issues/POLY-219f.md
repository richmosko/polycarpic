---
id: POLY-219f
title: Validate: red tests and gate
status: in-progress
milestone: POLY-M2
parent: POLY-219
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/reviews/POLY-219/**, process/cairn/issues/POLY-219.md, pnpm-lock.yaml, package.json, apps/*/package.json, packages/*/package.json, layers.json, eslint.config.js, infra/ci/**, scripts/layers/**, tests/**, .github/workflows/**, .gitignore, pnpm-workspace.yaml, apps/**, packages/**, infra/postgres/**, infra/backup/**]
stage: execute
estimate.cost_usd: "36.00"
estimate.gate_cycles: 20
labels: []
priority: null
pr: null
created: 2026-12-13
updated: 2026-12-13
---

Red tests first, the security tests T1 to T15 each shown red on a planted fault, and the gate for POLY-219.