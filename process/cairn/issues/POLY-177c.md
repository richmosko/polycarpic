---
id: POLY-177c
title: Polish: notice kinds and mail wording
status: done
milestone: POLY-M1
parent: POLY-177
blocked_by: []
assignee: backend-lead
paths: [packages/db/migrations/**, packages/tenancy/src/offers.ts, packages/mail/src/templates.ts, process/cairn/issues/POLY-177c.md]
stage: execute
estimate.cost_usd: "4.00"
estimate.gate_cycles: 2
actual.cost_usd: "0.5840"
actual.tokens: 2502778
actual.gate_cycles: 3
actual.wall_clock: 17
ratio: "0.15"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Ruling R1 and the mail wording row: migration 0032 replacing `app.my_notices()` in place, the `NoticeKind` type, and "Polycarpic" in the older emails.

## Acceptance criteria

- [ ] 0032 changes only the kinds the ruling and its addendum name; signature, owner and grants are unchanged.
- [ ] The older emails say "Polycarpic"; qa's exact pins are green.