---
id: POLY-130d
title: Build: seal, open and opener
status: done
milestone: POLY-M2
parent: POLY-130
blocked_by: []
assignee: backend-lead
paths: [packages/secrets/**, packages/config/**, pnpm-lock.yaml, package.json, scripts/layers/**, layers.json, eslint.config.js, tests/layers/**, process/cairn/reviews/POLY-130/**, process/cairn/issues/POLY-130.md]
stage: execute
estimate.cost_usd: "20.00"
estimate.gate_cycles: 3
actual.cost_usd: "1.4515"
actual.tokens: 7126394
actual.gate_cycles: 2
actual.wall_clock: 1131
ratio: "0.07"
labels: [security]
priority: P2
pr: null
created: 2026-12-04
updated: 2026-12-05
---

The build of packages/secrets to the ruling: seal on the index, open and the opener factory on ./open, the keyring reader, and the module-graph check.