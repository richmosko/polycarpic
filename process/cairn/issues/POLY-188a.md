---
id: POLY-188a
title: Lint 2: ruling and review
status: done
milestone: POLY-D
parent: POLY-188
blocked_by: []
assignee: seceng
paths: [packages/**, apps/**, tests/**, scripts/layers/**, infra/ci/**, infra/postgres/**, .github/workflows/**, layers.json, eslint.config.js, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, docs/SECURITY/**, docs/ARCH/**, process/cairn/reviews/POLY-188/**, process/cairn/issues/**]
stage: review
estimate.cost_usd: "8.00"
estimate.gate_cycles: 2
actual.cost_usd: "3.5625"
actual.tokens: 9419183
actual.gate_cycles: 5
actual.wall_clock: 24
ratio: "0.45"
labels: [bloat]
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The ruling on F8 and F3 before any test, then one review of the build sha.

## Acceptance criteria
- [ ] The ruling names every existing call the F8 rule would refuse, and the verdict names each ruled point as met or not.