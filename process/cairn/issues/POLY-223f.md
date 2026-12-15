---
id: POLY-223f
title: Tests: combine reds, planted faults and the gate
status: done
milestone: POLY-M2
parent: POLY-223
blocked_by: []
assignee: qa-engineer
paths: [apps/web/**, packages/**, infra/**, scripts/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, .gitignore, .github/workflows/**, infra/ci/**, scripts/layers/**, process/cairn/reviews/POLY-223/**, process/cairn/issues/POLY-223.md, process/cairn/issues/POLY-189.md, process/cairn/issues/POLY-71.md]
stage: execute
estimate.cost_usd: "40.00"
estimate.gate_cycles: 14
actual.cost_usd: "11.2507"
actual.tokens: 32710318
actual.gate_cycles: 10
actual.wall_clock: 378
ratio: "0.28"
labels: []
priority: null
pr: null
created: 2026-12-14
updated: 2026-12-15
---

Red tests first, each security test shown red on its planted fault, a chain holding both versions through verifier, export and restore, and the gate run. Parent: POLY-223.