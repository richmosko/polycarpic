# POLY-244 validation (qa-engineer, 2026-12-17)

Build: **77e7dea0a** (source as 09d2825cb; the commits after it change tests only). Parent: 5beba4a6c. One machine, the lead's slot, nothing
else running. Timings are 10-run medians in ms (the Dashboard on the 100,000-line book: 3 runs), taken with `diag/measure.diag.ts` on
7f69cc8a2, whose source is 77e7dea0a's. "Before" is before ANALYZE (no statistics), "after" is after it.

## Criteria

| # | Criterion | Result | Proved by |
|---|---|---|---|
| 1 | Each read above is fixed, or ruled acceptable with its numbers | met | items 1–7 below, each with its test and plant |
| 2 | The named list in page-reads-plan.test.ts is empty, or each entry left has a reason | met | `KNOWN = []`; `tests/db/page-reads-plan.test.ts` 48/48 |
| 3 | Search on a large book without statistics stays under 1 s | met | 100,000 lines: 135.6 ms, 200 on every run (parent 3,038 ms, 503 on all); 48 months 17.4 ms (parent 844.6); `search-unanalyzed`, `dashboard-hand-book` (search "hand"), `search-ties` |
| 4 | The Dashboard measured on a book larger than POLY-238's, against the 2 s budget | met | 100,000 lines: 539.3 ms before, 385.6 after (parent 43,840 and 468); `dashboard-hand-book` |
| 5 | The chart read under 150 ms at 100,000 lines, manager and viewer | met | manager 94.9 before, 97.7 after; viewer 88.0, 88.2 (parent manager 118, 254); `chart-one-pass` |
| 6 | The loser of two ungroups at once always gets `already_corrected` | met | `tests/db/ungroup-race.test.ts` 2/2 (parent: the loser got `ungroup_groups`) |
| 7 | T2 and SC5 (c) no longer depend on timing | met | T2 computes its code once (`step-up-reauth` 37/37); SC5 (c) counts fetches in the page at their abort (5/5 green; plant: abort removed, red with 4 in flight). The parent's watcher read 2 because Playwright reports an abort and the next request 0–2 ms apart in either order; the page never had two |

## Items

| Item | Fix | Test | Plant (on 77e7dea0a) | Red |
|---|---|---|---|---|
| 1 register link | two lookups, no "or" | `tests/layers/poly-244-register-link.test.ts`; 12-month register reads 111 entries without statistics (parent 16,336) | P1 gl-reads.ts back to the parent | 1 |
| 2 search, no statistics | `searchPosted` reads each set once; candidates WITH TIES before the sums | `search-unanalyzed` (bank-fed, 24 and 48 months), `dashboard-hand-book` search "hand" (hand entries), `search-ties` | P2 search.ts back to the parent; P2b back to f64378ee2 (`hs` once per hand entry, 4,000,000 rows against 16,000); P2c `ROWS ONLY` for `WITH TIES` | 4; 1; 1 (5 of 5 runs) |
| 3 read settings | `withEntityRead` on every listed GET and page load | `tests/layers/poly-244-read-settings.test.ts`; `page-reads-plan` settings tests | P3a the chart GET on bare `withSession`; P3b `withEntityRead` without the settings, under the layer test and under the db test | 1; 1; 20 |
| 4 `LIVE` | carries its own entity filter | `tests/layers/poly-244-live.test.ts` | P4 manual-reads.ts back to the parent | 1 |
| 5 chart one pass | the manager checks share the balances' pass | `tests/db/chart-one-pass.test.ts` (≤ 1.5 × own lines) | P5 chart.ts back to the parent (4,816 against 3,612) | 2 |
| 6 ungroup race | the loser reads `reversed` again | `tests/db/ungroup-race.test.ts` | P6 import-ungroup.ts back to the parent | 1 |
| 7 Dashboard, larger books | `recentHandEntries` from the counted lines | `tests/db/dashboard-hand-book.test.ts` (2,000 hand entries, a far walk; the near case rests on `page-reads-plan`) | P7 dashboard.ts back to the parent (8,000,000 index entries against 16,000) | 1 |

Clean runs on 77e7dea0a: layers 142/142, page-reads-plan 48/48, chart-one-pass 7/7, ungroup-race 2/2, search-unanalyzed 4/4,
dashboard-hand-book 3/3, search-timing 19/19, step-up-reauth 37/37, search-ties 3/3. Script: `plants/run-plants.sh`. T2 has no plant:
its fault shows only when a run crosses a 30 s code window. `search-ties` is green with f64378ee2's `search.ts` too, so the new form
gives the old answer.

## Timings

| Book | Read | Parent before → after | Build before → after |
|---|---|---|---|
| 12 months | Dashboard | 45.4 → 38.9 | 56.7 → 40.3 |
| 12 months | Search | 325.9 → 10.9 | 12.0 → 11.9 |
| 24 months | Dashboard | 71.2 → 46.4 | 72.6 → 47.0 |
| 24 months | Search | 1,319.5 → 11.4 | 12.8 → 9.6 |
| 48 months | Dashboard | 114.5 → 60.0 | 114.8 → 62.9 |
| 48 months | Search | 844.6 → 8.9 | 17.4 → 14.3 |
| 100,000 lines | Dashboard | 43,840 → 468 | 539.3 → 385.6 |
| 100,000 lines | Search "ben" | 3,038 (503) → 179 | 135.6 → 133.3 |
| 100,000 lines | Chart, manager | 118 → 254 | 94.9 → 97.7 |
| 100,000 lines | Chart, viewer | 88 → 90 | 88.0 → 88.2 |
| 100,000 lines | Register | 125 → 138 | 119.3 → 141.1 |

The Persona Dashboard figures move within run-to-run noise (12 months before ANALYZE: 42.4 on f64378ee2, 56.7 on 7f69cc8a2, same
Dashboard source). General Ledger and Transactions are unchanged within 5 ms at every size (`diag/` times.json).

## Suite time

The new db files, all in the tenancy area (parallel): chart-one-pass 8 s, ungroup-race 5 s, search-unanalyzed 32 s,
dashboard-hand-book 9 s, search-ties 6 s; 60 s of file time on this machine. page-reads-plan stays at 41 s. CI's db job cap is
15 min (`.github/workflows/ci.yml`); its longest shard took 10 min 6 s on run 50014414929. No db test of this branch has run in CI yet.
