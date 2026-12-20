---
id: POLY-188c
title: Lint 2: the build
status: done
milestone: POLY-D
parent: POLY-188
blocked_by: []
assignee: backend-lead
paths: [packages/**, apps/**, tests/**, scripts/layers/**, infra/ci/**, infra/postgres/**, .github/workflows/**, layers.json, eslint.config.js, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, docs/SECURITY/**, docs/ARCH/**, process/cairn/reviews/POLY-188/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "10.00"
estimate.gate_cycles: 1
actual.cost_usd: "2.4543"
actual.tokens: 5745275
actual.gate_cycles: 2
actual.wall_clock: 18
ratio: "0.25"
labels: [bloat]
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The build of POLY-188 against seceng's ruling.

## Acceptance criteria
- [ ] The build passes qa's tests and seceng's review.