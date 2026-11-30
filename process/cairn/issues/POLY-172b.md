---
id: POLY-172b
title: Remove directories, build check
status: done
milestone: POLY-D
parent: POLY-172
blocked_by: []
assignee: devops-engineer
paths: [spikes/**, prototype/**, .dockerignore, eslint.config.js, infra/ci/**, .github/workflows/ci.yml, tests/ci/**, tests/image/dockerfile.test.ts, process/cairn/reviews/POLY-76/**, process/cairn/reviews/POLY-148/**, process/cairn/issues/POLY-172.md, process/cairn/issues/POLY-172b.md]
stage: execute
estimate.cost_usd: "8.00"
estimate.gate_cycles: 1
actual.cost_usd: "0.6109"
actual.tokens: 1555244
actual.gate_cycles: 1
actual.wall_clock: 3
ratio: "0.08"
labels: [infra, process]
priority: null
pr: null
created: 2026-11-30
updated: 2026-11-30
---

devops deletes `spikes/` and `prototype/`, removes every tracked reference, adds the CI check, and points the spike review records at the last commit that held the code.