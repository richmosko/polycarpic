---
id: POLY-268a
title: Image cleanup: tests
status: done
milestone: POLY-M2b
parent: POLY-268
blocked_by: []
assignee: qa-engineer
paths: [infra/**, tests/**, scripts/**, docs/INFRA/**, docs/SECURITY/**, docs/ARCH/**, .github/workflows/**, package.json, .gitignore, process/cairn/reviews/POLY-268/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "8.00"
estimate.gate_cycles: 1
actual.cost_usd: "11.5637"
actual.tokens: 23741589
actual.gate_cycles: 3
actual.wall_clock: 96
ratio: "1.45"
labels: [bloat]
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

Red tests for POLY-268 on the ops container harness, pushed before the build, then Validate and the ticked criteria.