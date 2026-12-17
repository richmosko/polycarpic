# POLY-244 parent findings (qa-244, 2026-12-17; parent 5beba4a6c, tests on a parent-only tree)

## 1. Six reads POLY-238 rewrote were never planned by page-reads-plan

`tests/db/helpers/page-reads.ts` sorted a statement by its first word. Each of the six opens with a `-- POLY-238` comment, so it was "other":
not planned, and no Seq Scan, foreign-row, bound or settings check ran on it. Fixed (leading comments stripped), then planned on the parent
in all five fixtures (three analyzed sizes, unanalyzed 12 and 24 months). Rows read over all loops / the entity's own rows:

| Read | Seq Scan | Over own in one loop | Over the bound (4 x own, floor 1,000) | Settings |
|---|---|---|---|---|
| natureTotals (custodial.ts:267) | none | none | none: journal_line 2 x own analyzed, 1 x unanalyzed; journal_entry 1 x (882 / 21 on the small instance, under the floor) | off / off in all five |
| accountGroups (dashboard.ts:242) | none | none | none: the same shape as natureTotals | off / off |
| liabilityAccounts (dashboard.ts:296) | none | none | none: the same shape | off / off |
| chartBalances (gl-reads.ts:128) | none | none | none: the same shape | off / off |
| adjustmentMatches (review-reads.ts:12) | none | none (raw_transaction 331 index entries against 330 own: one entry of raw_transaction_batch_idx, not traced; likely a dead tuple) | none: journal_entry 2 x own, raw_transaction 0.2 to 1.2 x | off / off |
| openingsBefore (review-reads.ts:37) | none | none (the same +1 index entry) | none: the same as adjustmentMatches | off / off |

No read of the six reads another entity's rows past its bound. Row security filters what the user gets back in any case.

## 2. The plan helper did not count bitmap index entries

`scansOf` counted only nodes with a relation. A Bitmap Index Scan has none, so a BitmapAnd that matches every line of the entity once per
outer row read nothing by the count. On the 100,000-line book with no statistics, recentHandEntries (dashboard.ts:453) does exactly that:
journal_line_account_idx matched 100,000 entries in each of 40,000 loops (4 x 10^9), while the heap node read 2 rows a loop; 44.4 s.
Index entries now count against the heap above them, held to the bound over all loops (not to own per loop: entries include dead tuples).
`tests/db/helpers/search.ts` has its own `scansOf` with the same gap (search-cost and search-timing use it); not changed here.

## 3. The plan test fails closed now

`recordPage` throws, by site, on a statement that names a public table and is neither a read nor a write. `PLANNED` pins the read sites each
page must plan. Plants on the parent: A (comment strip undone) 30 red, each naming the unplanned read; B (A with the throw off) 11 red, the
pins naming natureTotals, accountGroups, liabilityAccounts and chartBalances. Baseline: 1 red (item 1's register check).

## 4. Other start-of-text classifiers

- `packages/auth/src/routing-pool.ts:26-27, 76-79, 115` (production): PASS and CONTROL are anchored at the start of the trimmed text. A
  statement led by a comment (`-- x` then `COMMIT`) is neither, so it is sent as a plain statement and the refusal at :115 does not fire.
  The SQL comes from Better Auth's adapter, not from a user. For seceng.
- `tests/db/helpers/search.ts:84` finds BEGIN by its first word; pg sends BEGIN bare, so it holds. The search helpers otherwise sort by
  table names anywhere in the text. `tests/layers/helpers/entity-filter.ts` reads the TypeScript source, not the first word.

## 5. Dashboard on the 100,000-line book (lead's step 2)

Seed of POLY-206 (40,000 manual entries), autovacuum off on the five ledger tables of the throwaway database. Medians, ms:

| Read | no statistics | after ANALYZE |
|---|---|---|
| Dashboard (3 runs) | 43,840 | 468 |
| General Ledger | 129 | 104 |
| Register | 125 | 138 |
| Header search "ben" | 3,038 (503: the 3 s timeout, every run) | 179 |
| chartTree manager | 118 | **254** (the two EXISTS checks read 2,100,306 lines each once analyzed) |
| chartTree viewer | 88 | 90 |

Plans: `diag/parent-lines-noav/`. Autovacuum at the cluster's settings (Postgres defaults, naptime 60 s; production sets none) analyzed
journal_entry and journal_line 18 s after the seed's last commit (`diag/parent-lines-autovac` run, 84 s seed).
