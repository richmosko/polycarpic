---
id: POLY-170a
title: Hash cap ruling
status: done
milestone: POLY-M1
parent: POLY-170
blocked_by: []
assignee: architect
paths: [process/cairn/issues/POLY-170a.md, process/cairn/issues/POLY-170.md, process/cairn/reviews/POLY-170/**, docs/ARCH/**]
stage: plan
estimate.cost_usd: "5.00"
estimate.tokens: 6000000
estimate.gate_cycles: 1
actual.cost_usd: "2.6056"
actual.tokens: 4279569
actual.gate_cycles: 3
actual.wall_clock: 11
ratio: "0.52"
labels: [bloat]
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-29
---

Gate 1: rule where the cap on concurrent scrypt runs lives so that hash and verify both pass through it, the queue bound, the 503 shape, and how it sits with the common-password wrapper; fold in seceng's and devops's conditions.