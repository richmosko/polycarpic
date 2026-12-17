---
id: POLY-244
title: Page reads: older loops over own rows
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [ledger, performance]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-16
---

From POLY-238 (2026-12-17; `process/cairn/reviews/POLY-238/diag/README.md`). These reads go over the entity's own rows more often than needed. They show nothing of another entity; they cost time. `tests/db/page-reads-plan.test.ts` holds each at its present bound under this ID.

- `accountRegister` (packages/ledger/src/gl-reads.ts): the link lookup is an "or" across two columns, which no index serves, so it reads the entity's entries once per page row (649 × 25 on a 12-month book without statistics). Two lookups, one per column, would do.
- Header search on a book without statistics (a first large import, before autovacuum's ANALYZE): 305, 1,252 and 800 ms at 12, 24 and 48 months, against 10 ms with statistics; its limit is 3 s.
- The settings of POLY-238 are not on the `/api/v1/entities/[id]` reads (register, chart, journal entries, custodial accounts) or on the Custodial accounts, Connections, Rules and Export pages. On a small instance their plans may scan whole tables (seceng F1; not measured).
- `LIVE` in `packages/ledger/src/manual-reads.ts` leaves the entity filter to its caller (seceng F2). Every caller writes it today; give it a form that cannot be called without one.
- Dashboard on larger books: POLY-238 left it slower with statistics present (54 to 71 ms at the half share, 30 to 38 ms at 24 months, no change at 12), accepted by the Principal 2026-12-17. The added time grew with the book, so measure it again on larger books.
- From POLY-189: the chart read takes 149 ms at 100,000 lines. Two manager-only checks (66.6 and 50.5 ms) each pass over `journal_line`; have them share the balances' one pass, then measure again (POLY-206 qa-measure.md).
- From POLY-189: when two people ungroup the same entry at once, the loser can get 422 `ungroup_groups` where 409 `already_corrected` is right (`packages/ledger/src/import-ungroup.ts`). Before that refusal, read again whether the entry is reversed, or take the lock first as import-correct does.

## Acceptance criteria
- [ ] Each read above is fixed, or ruled acceptable with its numbers.
- [ ] The named list in page-reads-plan.test.ts is empty, or each entry left has a reason.
- [ ] Search on a large book without statistics stays under 1 s.
- [ ] The Dashboard is measured on a book larger than POLY-238's, with its time against the 2 s budget.
- [ ] The chart read is under 150 ms at 100,000 lines, for a manager and a viewer.
- [ ] The loser of two ungroups at once always gets `already_corrected`.
