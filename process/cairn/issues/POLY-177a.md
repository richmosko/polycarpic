---
id: POLY-177a
title: Polish: inventory and ruling
status: done
milestone: POLY-M1
parent: POLY-177
blocked_by: []
assignee: architect
paths: [process/cairn/reviews/POLY-177/**, process/cairn/issues/POLY-177.md, process/cairn/issues/POLY-178.md, process/cairn/issues/POLY-177a.md, docs/ARCH/**]
stage: plan
estimate.cost_usd: "5.00"
estimate.gate_cycles: 2
actual.cost_usd: "4.4653"
actual.tokens: 10634740
actual.gate_cycles: 4
actual.wall_clock: 12
ratio: "0.89"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Every criterion of POLY-177 and POLY-178 checked against the tree, then the ruling: who builds what, shared names, each builder's paths.

## Acceptance criteria

- [ ] `process/cairn/reviews/POLY-177/inventory.md` lists each criterion of both issues as met, part-met or open, with the file that shows it, and says whether any needs a migration.
- [ ] The ruling names each builder's rows and paths, and the assertions that would pass a wrong build.
