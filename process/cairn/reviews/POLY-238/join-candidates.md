# POLY-238 join candidates: bench (backend-238, 2026-12-16)

Harness: temp/bench238/joins.bench.ts (scratch). qa's pageWorld at a small share (own 300 posted + 30 waiting, 3,300 foreign) and a half share (own 4,500 + 450, 4,500 foreign + a seated entity as large); autovacuum off on every public table; pages visited first unanalyzed, then after ANALYZE. Settings on in build/C1/C2. Per cell: median ms of 5 visits / worst node rows×loops ÷ the page's own rows of that table (qa's TOTAL_BOUND is 4) / nodes over the bound. Source per column: parent 5b2d6ba83, build c991bd8b4, C1 e28af9abd (local), C2 00fe2de38 (local).

| size | stats | page | parent | build | C1 lookup | C2 entry-driven |
|---|---|---|---|---|---|---|
| a half share | analyzed | dashboard | 55.6 / 3 / 0 | 52.9 / 1 / 0 | 67.2 / 1 / 0 | 215.3 / 10 / 8 |
| a half share | analyzed | general-ledger | 16.6 / 1 / 0 | 17.2 / 1 / 0 | 21 / 2 / 0 | 19.6 / 1 / 0 |
| a half share | analyzed | register | 14.8 / 1 / 0 | 15.7 / 1 / 0 | 18.5 / 1 / 0 | 19 / 1 / 0 |
| a half share | analyzed | transactions | 669.5 / 224.95 / 1 | 251.8 / 224.95 / 1 | 1455.1 / 449.9 / 3 | 1464.1 / 449.9 / 3 |
| a half share | analyzed | transactions-posted | 668 / 224.95 / 1 | 247.9 / 224.95 / 1 | 1454.6 / 449.9 / 3 | 1436.7 / 449.9 / 3 |
| a half share | unanalyzed | dashboard | 79.7 / 2 / 0 | 82.5 / 1 / 0 | 83.8 / 2 / 0 | 8638.2 / 21 / 4 |
| a half share | unanalyzed | general-ledger | 27.7 / 18 / 1 | 31.4 / 18 / 1 | 28.7 / 18 / 1 | 5873.1 / 21 / 3 |
| a half share | unanalyzed | register | 15.9 / 1 / 0 | 16.5 / 1 / 0 | 16.1 / 1 / 0 | 18.7 / 1 / 0 |
| a half share | unanalyzed | transactions | 1329.2 / 449.9 / 3 | 1324.9 / 449.9 / 3 | 1452.1 / 449.9 / 3 | 1457.5 / 449.9 / 3 |
| a half share | unanalyzed | transactions-posted | 1332.8 / 449.9 / 3 | 1328.8 / 449.9 / 3 | 1445.3 / 449.9 / 3 | 1459.1 / 449.9 / 3 |
| a small share | analyzed | dashboard | 22.5 / 11.98 / 3 | 20.5 / 1 / 0 | 20.9 / 1 / 0 | 24.5 / 5 / 2 |
| a small share | analyzed | general-ledger | 11.6 / 1 / 0 | 12 / 1 / 0 | 12 / 2 / 0 | 9.9 / 1 / 0 |
| a small share | analyzed | register | 7.6 / 1 / 0 | 7.7 / 1 / 0 | 7.8 / 1 / 0 | 7.8 / 1 / 0 |
| a small share | analyzed | transactions | 83 / 29.9 / 3 | 40 / 29.9 / 3 | 41.6 / 29.9 / 3 | 41.8 / 29.9 / 3 |
| a small share | analyzed | transactions-posted | 83.2 / 29.9 / 3 | 41.9 / 29.9 / 3 | 45.2 / 29.9 / 3 | 42.5 / 29.9 / 3 |
| a small share | unanalyzed | dashboard | 38.5 / 42 / 6 | 40.6 / 42 / 7 | 39.3 / 42 / 6 | 257.7 / 6321 / 9 |
| a small share | unanalyzed | general-ledger | 11.6 / 19.01 / 1 | 14.2 / 19.01 / 1 | 13.7 / 2 / 0 | 166.3 / 6321 / 3 |
| a small share | unanalyzed | register | 6.8 / 1 / 0 | 7.5 / 1 / 0 | 8.6 / 1 / 0 | 8.8 / 1 / 0 |
| a small share | unanalyzed | transactions | 89.5 / 602 / 3 | 89.6 / 602 / 5 | 91.8 / 602 / 3 | 89.4 / 602 / 3 |
| a small share | unanalyzed | transactions-posted | 88.9 / 602 / 3 | 88.5 / 602 / 5 | 92.6 / 602 / 3 | 90.8 / 602 / 3 |

## Nodes over the bound, C1

- a small share, unanalyzed, dashboard: packages/ledger/src/custodial.ts:267 natureTotals journal_entry 1x3010; packages/ledger/src/custodial.ts:267 natureTotals journal_line 602x5; packages/ledger/src/dashboard.ts:168 balanceSheet journal_entry 1x4216; packages/ledger/src/dashboard.ts:168 balanceSheet journal_line 527x8; packages/ledger/src/dashboard.ts:291 liabilityAccounts journal_entry 1x12642; packages/ledger/src/dashboard.ts:291 liabilityAccounts journal_line 602x21
- a small share, unanalyzed, transactions: packages/ledger/src/review-reads.ts:12 adjustmentMatches raw_transaction 330x602; packages/ledger/src/review-reads.ts:32 openingsBefore journal_entry 1x9000; packages/ledger/src/review-reads.ts:32 openingsBefore raw_transaction 330x602
- a small share, unanalyzed, transactions-posted: packages/ledger/src/review-reads.ts:12 adjustmentMatches raw_transaction 330x602; packages/ledger/src/review-reads.ts:32 openingsBefore journal_entry 1x9000; packages/ledger/src/review-reads.ts:32 openingsBefore raw_transaction 330x602
- a small share, analyzed, transactions: packages/ledger/src/review-reads.ts:12 adjustmentMatches journal_line 300x30; packages/ledger/src/review-reads.ts:32 openingsBefore journal_entry 1x9000; packages/ledger/src/review-reads.ts:32 openingsBefore journal_line 300x30
- a small share, analyzed, transactions-posted: packages/ledger/src/review-reads.ts:12 adjustmentMatches journal_line 300x30; packages/ledger/src/review-reads.ts:32 openingsBefore journal_entry 1x9000; packages/ledger/src/review-reads.ts:32 openingsBefore journal_line 300x30
- a half share, unanalyzed, general-ledger: packages/ledger/src/chart.ts:425 chartTree journal_line 7716x21
- a half share, unanalyzed, transactions: packages/ledger/src/review-reads.ts:12 adjustmentMatches journal_line 4500x450; packages/ledger/src/review-reads.ts:32 openingsBefore journal_entry 1x2025000; packages/ledger/src/review-reads.ts:32 openingsBefore journal_line 4500x450
- a half share, unanalyzed, transactions-posted: packages/ledger/src/review-reads.ts:12 adjustmentMatches journal_line 4500x450; packages/ledger/src/review-reads.ts:32 openingsBefore journal_entry 1x2025000; packages/ledger/src/review-reads.ts:32 openingsBefore journal_line 4500x450
- a half share, analyzed, transactions: packages/ledger/src/review-reads.ts:12 adjustmentMatches journal_line 4500x450; packages/ledger/src/review-reads.ts:32 openingsBefore journal_entry 1x2025000; packages/ledger/src/review-reads.ts:32 openingsBefore journal_line 4500x450
- a half share, analyzed, transactions-posted: packages/ledger/src/review-reads.ts:12 adjustmentMatches journal_line 4500x450; packages/ledger/src/review-reads.ts:32 openingsBefore journal_entry 1x2025000; packages/ledger/src/review-reads.ts:32 openingsBefore journal_line 4500x450

## (b): why the planner takes another index without statistics (probes, half share, as the manager, settings on)

Unanalyzed, the entity condition is estimated at 2 rows on journal_entry (actual 4,501) and 4 on journal_line (actual 9,002). The policy's
own `entity_id = ANY(visible)` and the page's constant both sit on entity_id, and with no statistics each takes the default equality
selectivity, so their product makes the entity look nearly empty. An inner index scan on entity_id alone (either
journal_entry_entity_id_id_key or journal_entry_entity_id_journal_number_key: equal estimates, the planner picks either) then costs
about the same as a pkey lookup, so a nested loop re-reads the whole entity per outer row. Analyzed: 4,018 estimated, hash join.
journal_entry_entity_id_id_key UNIQUE (entity_id, id) exists; the fault is the estimate, not a missing index.

## C3 (local 3bac664f3): C1 plus
- accountGroups, liabilityAccounts, natureTotals: each account's book as a MATERIALIZED per-account sum, then joined; balanceSheet's s MATERIALIZED.
- rowSeries: each row's own account's lines by (entity, account) in a LATERAL, then each line's entry by id; the "other nature" EXISTS likewise.
- chartTree: balance held sums each account once (MATERIALIZED) before the roll-up; the EXISTS checks as per-account lookups (OFFSET 0).
- adjustmentMatches, openingsBefore: the rows asked about, and the entity's live adjustments (openings), each read once as MATERIALIZED sets, matched in memory. These two read 450 x own lines on the parent too (the Transactions 645 ms).
Not yet measured. Source filter test passes (138); ledger units 170.

## C3 step 1 (rebased, local 1fa381ac3 joins / 611a4824b chartTree sums / c7dd22b8d review sets; same tree as 3bac664f3)
dashboard-timing (unanalyzed Persona 1, 12 months, 649 rows): green, median 40 ms (parent 66, build 1,370). page-reads-plan: 37 passed, 8 failed.
- Small instance (analyzed, 21 own entries, 20 own drafts), all 5 pages: every by-id lookup (LATERAL e, LIVE's NOT EXISTS r, the draft lateral) is
  planned as a Bitmap Heap Scan on the entity's rows per loop: 21 x 21 = 441 on journal_entry, 20 x 20 = 400 on draft. With statistics on a
  tiny table, reading the entity's 21 rows costs the planner about what the unique lookup does, so it may pick either. Own rows only, no
  foreign row; the reads stay linear once the entity is larger. Over qa's TOTAL_BOUND (4 x own) only while own is tiny.
- Unanalyzed Persona 12 and 24 months, General Ledger: chartBalances' line set is re-read per account (1,298 x 24; 2,656 x 24): it is the one
  sum C3 did not move into a one-pass per-account set.
- Same books, Register: the link lookup (LATERAL lk, an OR of j.id = r.reverses_entry_id and j.reverses_entry_id = r.id) cannot use an index
  for an OR across two columns, so it reads the entity's entries per page row (649 x 25). Present on the parent too.

## Full C3 run (14b9f91e4, 86a674aa3, f6427ce0e on 926915974): parent (5b2d6ba83) against C3, back to back
median ms of 5 (max) / worst node rows x loops over own rows

| size | stats | page | parent ms (min-max) / ratio | C3 ms (min-max) / ratio |
|---|---|---|---|---|
| a half share | analyzed | dashboard | 61 (63) / 3 | 73.3 (74.5) / 1 |
| a half share | analyzed | general-ledger | 17.4 (19.5) / 1 | 17 (17.4) / 1 |
| a half share | analyzed | register | 15.7 (16.1) / 1 | 18.4 (18.6) / 1 |
| a half share | analyzed | transactions | 678.8 (682.9) / 224.95 | 125.7 (130.5) / 1 |
| a half share | analyzed | transactions-posted | 681.2 (693.1) / 224.95 | 128.7 (136.2) / 1 |
| a half share | unanalyzed | dashboard | 82.8 (87.7) / 2 | 79.3 (81.7) / 2 |
| a half share | unanalyzed | general-ledger | 27.7 (29) / 18 | 19.5 (19.5) / 1 |
| a half share | unanalyzed | register | 17.1 (17.5) / 1 | 17.7 (19) / 1 |
| a half share | unanalyzed | transactions | 1331.9 (1333.3) / 449.9 | 122 (132.4) / 1 |
| a half share | unanalyzed | transactions-posted | 1339.6 (1353.1) / 449.9 | 125.1 (132) / 1 |
| a small share | analyzed | dashboard | 24.2 (26.4) / 11.98 | 23.9 (26.9) / 1 |
| a small share | analyzed | general-ledger | 11.7 (11.8) / 1 | 12.1 (14.1) / 1 |
| a small share | analyzed | register | 7.4 (7.6) / 1 | 8 (8) / 1 |
| a small share | analyzed | transactions | 90.3 (95.5) / 29.9 | 35.8 (38.5) / 1 |
| a small share | analyzed | transactions-posted | 90 (91.1) / 29.9 | 36.7 (39) / 1 |
| a small share | unanalyzed | dashboard | 42.3 (45.7) / 42 | 26.6 (30) / 2 |
| a small share | unanalyzed | general-ledger | 15.2 (15.4) / 19.5 | 10.8 (13.7) / 1 |
| a small share | unanalyzed | register | 6.7 (7.8) / 1 | 6.6 (8.4) / 1 |
| a small share | unanalyzed | transactions | 92.1 (97.8) / 602 | 34.4 (35.8) / 1 |
| a small share | unanalyzed | transactions-posted | 94.7 (97.3) / 602 | 38.5 (44.7) / 1 |

dashboard-timing unanalyzed 38 ms (median), after ANALYZE 30 ms. Equality old c991bd8b4 vs new: identical rows for adjustmentMatches (5), openingsBefore (3), balance held (7), chartBalances (22, year and month) on the review book, and on two page fixtures.
