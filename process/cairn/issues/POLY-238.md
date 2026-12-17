---
id: POLY-238
title: Dashboard reads: time no longer follows other entities' rows
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
paths: [packages/ledger/**, packages/posting/**, packages/import/**, packages/db/**, apps/web/**, docs/SECURITY/**, docs/ARCH/**, tests/**, layers.json, eslint.config.js, infra/ci/**, process/cairn/reviews/POLY-238/**, process/cairn/issues/POLY-238.md]
labels: [security]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/257
created: 2026-12-16
updated: 2026-12-16
---

Found while measuring header search (POLY-225, process/cairn/reviews/POLY-225/measure/seceng-sc6.md). The dashboard's per-account balance read (packages/ledger/src/dashboard.ts) scans whole tables and lets row-level security drop the rows of other entities. Its time therefore grows with books the caller has no seat in: 21.8 to 35.4 ms as foreign rows double beside a 5,000-row caller. A member could learn roughly how much others hold and how active they are, never any content.

With the treatment search gets (the entity filter on every table read, enable_seqscan and jit off for the transaction only) the same read measured 12.0 to 13.2 ms.

## Acceptance criteria
- [x] Every read that backs the dashboard, General Ledger and Transactions pages is listed, with whether it scans a whole table at a small share, a half share and on a small instance. (reads.md; tests/layers/poly-238-page-filter.test.ts; validation.md @ aaaceca70)
- [x] No listed read scans raw_transaction, draft, journal_entry or journal_line whole, shown by a plan test that goes red on a planted removal of the filter. (tests/db/page-reads-plan.test.ts, red on plants P1, P2, P7; validation.md @ aaaceca70)
- [x] No page is slower than before at Persona 1's size, and the 2 s page budget holds. (Budget: tests/db/dashboard-timing.test.ts, 54 ms median. Slower pages accepted by the Principal, 2026-12-17: Dashboard +16.6 ms and Register +3.2 ms at the half share, Dashboard +8 ms at 24 months; validation.md @ aaaceca70)

## Comments

### @team-lead — 2026-12-16

Placed in POLY-M2c by the Principal, 2026-12-16 ("put POLY-238 in POLY-M2c"). It runs first there, before POLY-189: both edit packages/ledger.

### @team-lead — 2026-12-16

Feature started. Branch: `feature/poly-238-dashboard-reads-timing`.

Tier: Standard, confirmed by the Principal 2026-12-17 ("yes, start POLY-238 as a Standard loop"). Reads only, behind guards already built. One reviewer, seceng, since the fault is a timing channel. Estimate $20 to $35, 30 to 75 minutes plus about 15 minutes of CI.

Plan (stands in for a ruling):
1. qa lists every read that the Dashboard, General Ledger and Transactions page loads run (layout load included), with its source line and whether its plan scans raw_transaction, draft, journal_entry or journal_line whole at a small share, a half share and on a small instance. The fixtures of tests/db/search-timing.test.ts are the base. The list goes to `process/cairn/reviews/POLY-238/reads.md`.
2. The form is the one search uses (SECURITY C-97): every table read in a listed statement carries the entity filter, joins and subqueries included, and the read's transaction sets enable_seqscan and jit off, transaction-local. One shared function sets them; search calls the same one, and its statement_timeout stays its own. No write transaction gets the settings, and no pooled connection keeps them.
3. Plan tests, never wall time: no Seq Scan on the four tables and no foreign row read, in the page's own transaction. Each is shown red on a planted removal of the entity filter, and red with the settings removed.
4. Before and after at Persona 1's size, same machine, back to back, for each page: no page slower than before beyond the run's own noise, and dashboard-timing.test.ts stays under 2 s.
5. No migration and no new index. If a read needs one, stop and tell the lead.
6. Out of scope: query rewrites for speed at large books (POLY-189 holds the chart read's item), and the remainder from shared heap pages, which SECURITY C-97 already states.

A read that gets slower under the settings is brought to the lead with its numbers, not exempted by the builder.

### @team-lead — 2026-12-16

Criterion 3 is closed by the Principal's decision, 2026-12-17: "yes, accept it and open the PR".

Accepted: with statistics present, the Dashboard goes from 54 to 71 ms and the account register from 16 to 19 ms on the half-share book; the Dashboard goes from 30 to 38 ms at 24 months and does not change at 12. The 2 s budget holds. Reason: the added time is small and follows the entity's own book, where the old reads followed every other entity's rows.

Passed over: one more round to find the 17 ms, with more cost and no certain result. POLY-244 measures the Dashboard again on larger books.

### @team-lead — 2026-12-16

PR opened: https://github.com/richmosko/polycarpic/pull/257. Closes when it merges.
