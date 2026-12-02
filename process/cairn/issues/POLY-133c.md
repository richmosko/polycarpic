---
id: POLY-133c
title: Selector: security conditions and review
status: done
milestone: POLY-M1
parent: POLY-133
blocked_by: []
assignee: seceng
paths: [process/cairn/reviews/POLY-133/**, process/cairn/issues/POLY-133c.md, docs/SECURITY/**]
stage: review
estimate.cost_usd: "6.00"
estimate.gate_cycles: 2
actual.cost_usd: "2.9432"
actual.tokens: 6665151
actual.gate_cycles: 7
actual.wall_clock: 65
ratio: "0.49"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Conditions written before the ruling, then the review of the built sha.

## Acceptance criteria

- [ ] `process/cairn/reviews/POLY-133/security-conditions.md` states the conditions for the last-viewed hint, the address carrier and the avatar cluster (what a viewer may learn), before the ruling.
- [ ] Every drawn action is checked against SECURITY §4.2's matrix.
- [ ] `security-review.md` records a pass on the exact built sha, with any condition discharged by a test shown red first.
