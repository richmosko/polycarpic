---
id: POLY-188b
title: Lint 2: tests and validate
status: done
milestone: POLY-D
parent: POLY-188
blocked_by: []
assignee: qa-engineer
paths: [packages/**, apps/**, tests/**, scripts/layers/**, infra/ci/**, infra/postgres/**, .github/workflows/**, layers.json, eslint.config.js, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, docs/SECURITY/**, docs/ARCH/**, process/cairn/reviews/POLY-188/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "8.00"
estimate.gate_cycles: 1
actual.cost_usd: "9.7775"
actual.tokens: 25560143
actual.gate_cycles: 3
actual.wall_clock: 23
ratio: "1.22"
labels: [bloat]
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The red tests for POLY-188 after the ruling, then Validate and the ticking of its criteria.

## Acceptance criteria
- [ ] Each criterion of POLY-188 is ticked with its proving test, each shown red first.