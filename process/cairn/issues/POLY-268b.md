---
id: POLY-268b
title: Image cleanup: the build
status: done
milestone: POLY-M2b
parent: POLY-268
blocked_by: []
assignee: devops-engineer
paths: [infra/**, tests/**, scripts/**, docs/INFRA/**, docs/SECURITY/**, docs/ARCH/**, .github/workflows/**, package.json, .gitignore, process/cairn/reviews/POLY-268/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "10.00"
estimate.gate_cycles: 1
actual.cost_usd: "3.8866"
actual.tokens: 21057876
actual.gate_cycles: 2
actual.wall_clock: 76
ratio: "0.39"
labels: [bloat]
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The build of POLY-268 against the lead's plan: image removal by pointer digest in the deploy tool, the status line, the one-time cleanup runbook step, INFRA's text.