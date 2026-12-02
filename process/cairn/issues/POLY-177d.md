---
id: POLY-177d
title: Polish: screens, error page, cleanup
status: done
milestone: POLY-M1
parent: POLY-177
blocked_by: []
assignee: frontend-lead
paths: [apps/web/src/**, apps/web/openapi/**, process/cairn/issues/POLY-177d.md]
stage: execute
estimate.cost_usd: "12.00"
estimate.gate_cycles: 2
actual.cost_usd: "3.5235"
actual.tokens: 20316653
actual.gate_cycles: 4
actual.wall_clock: 75
ratio: "0.29"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

The frontend rows of the ruling's §6 table: wording and layout fixes, the notice copy, the removed branches of R2, the shell rows of R6, the error page of R5 from the drawn screen, and the shots of §3.

## Acceptance criteria

- [ ] Each row is green on qa's tests.
- [ ] The error page is built from POLY-177b's drawn screen.
- [ ] The shots of §3 are in the main checkout's `temp/poly-177-built/`.