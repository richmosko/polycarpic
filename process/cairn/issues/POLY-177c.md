---
id: POLY-177c
title: Polish: notice kinds and mail wording
status: in-progress
milestone: POLY-M1
parent: POLY-177
blocked_by: []
assignee: backend-lead
paths: [packages/db/migrations/**, packages/tenancy/src/offers.ts, packages/mail/src/templates.ts, process/cairn/issues/POLY-177c.md]
stage: execute
estimate.cost_usd: "4.00"
estimate.gate_cycles: 2
labels: []
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Ruling R1 and the mail wording row: migration 0032 replacing `app.my_notices()` in place, the `NoticeKind` type, and "Polycarpic" in the older emails.

## Acceptance criteria

- [ ] 0032 changes only the kinds the ruling and its addendum name; signature, owner and grants are unchanged.
- [ ] The older emails say "Polycarpic"; qa's exact pins are green.