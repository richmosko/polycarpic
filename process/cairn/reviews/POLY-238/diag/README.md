# POLY-238 diagnosis: pages and search on an unanalyzed book

qa-engineer, 2026-12-17. The fixture is Persona 1's own book as the product posts it (`tests/db/helpers/persona-book.ts`, the
dashboard-timing fixture), at 12, 24 and 48 months (649, 1,328 and 2,628 bank rows), with no other entity. The harness is
`unanalyzed.diag.ts`. It runs one warm-up, then 3 timed visits per page and 3 searches through the route, first with no ANALYZE and then
after one. Parent 5b2d6ba83 and build c991bd8b4 (tested at 08d76c563) ran back to back on a quiet machine. `*/times.json` holds every run
and the slowest statements. `{build,parent}-12/plans-before.json` holds EXPLAIN (ANALYZE, BUFFERS) of the 6 slowest statements at 12
months before ANALYZE. Autovacuum had not analyzed any table during any phase (recorded in times.json).

## Median ms, before ANALYZE → after

| Page | parent 12 | build 12 | parent 24 | build 24 | parent 48 | build 48 |
|---|---|---|---|---|---|---|
| Dashboard | 62 → 28 | **1376** → 27 | 115 → 34 | 112 → 29 | 200 → 41 | 201 → 39 |
| General Ledger | **651** → 13 | **647** → 13 | 49 → 16 | 52 → 12 | 90 → 19 | 95 → 14 |
| Register | 10 → 8 | 10 → 7 | 8 → 8 | 7 → 7 | 6 → 7 | 6 → 7 |
| Transactions | 26 → 235 | 24 → 23 | 26 → 238 | 30 → 22 | 31 → 242 | 29 → 29 |
| Header search | **305** → 10 | **312** → 9 | **1252** → 10 | **1241** → 10 | **800** → 10 | **800** → 10 |

## Answers

1. **Statements.** Build at 12 months: liabilityAccounts (dashboard.ts:291) 965 ms, balanceSheet (:168) 428 ms, natureTotals
   (custodial.ts:267) 278 ms, accountGroups (:242) 131 ms. Each has the same shape: a Nested Loop whose inner Index Scan on journal_entry
   uses only `entity_id = <const>` as its Index Cond (index journal_entry_entity_id_journal_number_key) and applies `e.id = l.entry_id`
   as a join filter, reading 325 rows per loop for every line (liabilityAccounts: 325 × 31,152 loops). On the parent the same joins look
   up journal_entry by its key, 1 row per loop. The parent's General Ledger shows the same shape in chartBalances (gl-reads.ts:128,
   325 × 31,152), which explains its 651 ms. The build's General Ledger also takes 647 ms, but no statement in it shows the 325-row loop; that time is not yet traced to a statement.
2. **Cause.** The filters alone. On the build at 12 months, enable_seqscan back on gave 1315 ms and jit back on gave 1366 ms (dashboard-timing,
   5 runs each); neither setting changes it.
3. **Statistics.** They matter: every slow case goes to 9 to 41 ms after one ANALYZE. A newly set up instance, or a large first import,
   meets these plans until autovacuum analyzes the tables. The parent has the same exposure on General Ledger and search today.
4. **Growth.** Not with the square, by size: the 12-month book is the bad case. At 24 and 48 months the build equals the parent
   (dashboard 112 / 115 and 201 / 200 ms). The plans flip with the planner's guesses, not with size, so a bound on rows read is the
   test, not wall time.

## Header search (main's code, unchanged by this build)

Search on an unanalyzed book takes 305, 1,252 and 800 ms at 12, 24 and 48 months, against 9 to 10 ms after ANALYZE. Parent and build are
alike. The slow statement is searchPosted (search.ts:117), 1,200 ms at 24 months. That is under search's 3 s timeout here, not fixed, and
reported to the lead.

## What the total-rows bound shows (`page-reads-plan.test.ts`, TOTAL_BOUND = 4 × the page's own rows, over all loops)

- **Unanalyzed, 12 and 24 months:** Dashboard, General Ledger and Register are red on the build. Besides the 325-row loops, several reads
  re-read the entity's lines once per account: liabilityAccounts journal_line 1,298 × 24, balanceSheet × 11, natureTotals × 7, chartTree
  :425 × 24, and journal_entry by key once per such line (1 × 63,744). The parent has the same per-account loops and is red on 31 of 42.
  These grow with rows × accounts, not with the square.
- **Analyzed, build:** Transactions is red at all three sizes. adjustmentMatches (review-reads.ts:12) reads 2,025,000 journal_line rows at
  the half share (own 9,002), and openingsBefore (:32) reads 9,000 at the small share. The parent reads the same rows, and that is most of
  its 645 ms Transactions time; the build's 250 ms still includes it.
