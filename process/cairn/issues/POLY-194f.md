---
id: POLY-194f
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-194
blocked_by: []
assignee: qa-engineer
paths: [tests/**, apps/worker/**, apps/web/**, packages/**, infra/ci/**, infra/postgres/**, process/cairn/reviews/POLY-194/**, process/cairn/issues/POLY-194.md]
stage: execute
estimate.cost_usd: "30.00"
estimate.gate_cycles: 4
actual.cost_usd: "10.7797"
actual.tokens: 65161993
actual.gate_cycles: 8
actual.wall_clock: 100
ratio: "0.36"
labels: [bloat]
priority: null
pr: null
created: 2026-12-09
updated: 2026-12-09
---

Seam first, then red tests T1 to T15 and the e2e per ruling.md §7 and the security conditions; build-green check; criteria ticked.