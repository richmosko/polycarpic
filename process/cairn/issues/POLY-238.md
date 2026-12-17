---
id: POLY-238
title: Dashboard reads: time no longer follows other entities' rows
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
paths: [packages/ledger/**, apps/web/src/routes/dashboard/**, tests/**, docs/SECURITY/**]
labels: [security]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

Found while measuring header search (POLY-225, process/cairn/reviews/POLY-225/measure/seceng-sc6.md). The dashboard's per-account balance read (packages/ledger/src/dashboard.ts) scans whole tables and lets row-level security drop the rows of other entities. Its time therefore grows with books the caller has no seat in: 21.8 to 35.4 ms as foreign rows double beside a 5,000-row caller. A member could learn roughly how much others hold and how active they are, never any content.

With the treatment search gets (the entity filter on every table read, enable_seqscan and jit off for the transaction only) the same read measured 12.0 to 13.2 ms.

## Acceptance criteria
- [ ] Every read that backs the dashboard, General Ledger and Transactions pages is listed, with whether it scans a whole table at a small share, a half share and on a small instance.
- [ ] No listed read scans raw_transaction, draft, journal_entry or journal_line whole, shown by a plan test that goes red on a planted removal of the filter.
- [ ] No page is slower than before at Persona 1's size, and the 2 s page budget holds.

## Comments

### @team-lead — 2026-12-16

Placed in POLY-M2c by the Principal, 2026-12-16 ("put POLY-238 in POLY-M2c"). It runs first there, before POLY-189: both edit packages/ledger.
