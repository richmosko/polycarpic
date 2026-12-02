---
id: POLY-133a
title: Selector: inventory and ruling
status: done
milestone: POLY-M1
parent: POLY-133
blocked_by: []
assignee: architect
paths: [process/cairn/reviews/POLY-133/**, process/cairn/issues/POLY-133.md, process/cairn/issues/POLY-133a.md, docs/ARCH/**]
stage: plan
estimate.cost_usd: "6.00"
estimate.gate_cycles: 2
actual.cost_usd: "4.2081"
actual.tokens: 10372530
actual.gate_cycles: 5
actual.wall_clock: 15
ratio: "0.70"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Each POLY-133 criterion checked against the tree after POLY-129 and POLY-174, the issue trimmed to what is missing, then the build ruling: names, routes, who builds what and each builder's paths.

## Acceptance criteria

- [ ] `process/cairn/reviews/POLY-133/inventory.md` lists each criterion as met, part-met or missing, with the file and test that shows it.
- [ ] POLY-133's criteria are restated to what remains, the phone sidebar menu included.
- [ ] The ruling fixes every shared name and each builder's paths.
