---
id: POLY-220a
title: Plan: inventory, ruling and review
status: done
milestone: POLY-M2
parent: POLY-220
blocked_by: []
assignee: architect
paths: [process/cairn/reviews/POLY-220/**, process/cairn/issues/POLY-220.md, docs/ARCH/**, process/cairn/milestones/**]
stage: plan
estimate.cost_usd: "24.00"
estimate.gate_cycles: 3
actual.cost_usd: "9.3682"
actual.tokens: 24907973
actual.gate_cycles: 4
actual.wall_clock: 64
ratio: "0.39"
labels: [bloat]
priority: null
pr: null
created: 2026-12-13
updated: 2026-12-13
---

Inventory of every guard that reads the feed start or locks a custodial account (0053, 0054), the ruling (stored feed start, hand entries with no feed and before the feed start, a deliberate move, the feed end, the link guard, imports in the hand-kept range), the pins review and the build review.