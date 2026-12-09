---
id: POLY-201a
title: Persona tests
status: done
milestone: POLY-M2
parent: POLY-201
blocked_by: []
assignee: qa-engineer
paths: [packages/import/**, apps/worker/**, tests/**, process/cairn/reviews/POLY-201/**, process/cairn/issues/POLY-201.md, layers.json, eslint.config.js, packages/*/package.json, apps/*/package.json, pnpm-lock.yaml, package.json, infra/ci/**, scripts/layers/**, docs/ARCH/**]
stage: execute
estimate.cost_usd: "8.00"
estimate.gate_cycles: 2
actual.cost_usd: "1.0228"
actual.tokens: 3652503
actual.gate_cycles: 3
actual.wall_clock: 441
ratio: "0.13"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-09
updated: 2026-12-09
---

Red tests for POLY-201's criteria, written against the seam in the parent's plan comment, then the build-green check.