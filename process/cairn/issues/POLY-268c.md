---
id: POLY-268c
title: Image cleanup: security read
status: done
milestone: POLY-M2b
parent: POLY-268
blocked_by: []
assignee: seceng
paths: [infra/**, tests/**, scripts/**, docs/INFRA/**, docs/SECURITY/**, docs/ARCH/**, .github/workflows/**, package.json, .gitignore, process/cairn/reviews/POLY-268/**, process/cairn/issues/**]
stage: review
estimate.cost_usd: "4.00"
estimate.gate_cycles: 1
actual.cost_usd: "2.4366"
actual.tokens: 2957164
actual.gate_cycles: 2
actual.wall_clock: 77
ratio: "0.61"
labels: [bloat]
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

One read of one build sha of POLY-268: what the removal can delete if a pointer is forged or damaged, and that it cannot remove a running container's image.