# POLY-238 validation (qa-engineer, 2026-12-17)

Build: C3 at **aaaceca70**. Parent: 5b2d6ba83 (the red tests, no build). One machine, nothing else running, the lead's slot.

## Criteria

| # | Criterion | Result | Proved by |
|---|---|---|---|
| 1 | Every read behind the Dashboard, General Ledger and Transactions pages is listed, with its plan at three sizes | met | `reads.md` (45 read sites from the loads' own statements), `tests/layers/poly-238-page-filter.test.ts` (every table read in the listed functions carries the filter; one named exception, tax_tag) |
| 2 | No listed read scans raw_transaction, draft, journal_entry or journal_line whole; a plan test goes red on a planted removal of the filter | met | `tests/db/page-reads-plan.test.ts` (43 tests: 3 analyzed sizes, unanalyzed 12 and 24 months with a seated and a foreign book at 12, total-rows bound, settings, pool, writes), red on plants P1, P2, P7 below |
| 3 | No page slower than before at Persona 1's size; 2 s budget holds | **open** (with the Principal) | Dashboard +16.6 ms and Register +3.2 ms at the half share, analyzed (below); 2 s holds: dashboard-timing 54 ms median |

## Plants on aaaceca70 (`plants/run-plants.sh`; each checks its edit landed, then restores the file)

| Plant | Edit | Red tests |
|---|---|---|
| clean | none | static 172/172, search-timing 19/19, page-reads-plan 43/43 green |
| P1 | balanceSheet's journal_line filter dropped | 4: Dashboard at the small share, the half share and the small instance, and on the unanalyzed 12-month book (foreign row read; seceng F3) |
| P2 | Transactions counts' raw_transaction filter dropped | 6: Transactions and ?posted= at each analyzed size |
| P3 | settings back on | 21: every settings test, and the small-instance plans |
| P4 | settings session-level | 2: pool keeps them, write transaction gets them |
| P5 | settings set in every withSession | 2: write transaction, pool |
| P6 | balanceSheet's journal_entry filter dropped (inside the LATERAL) | 1: the static check names dashboard.ts balanceSheet e |
| P7 | c991bd8b4's plain join back in balanceSheet | 1: Dashboard on the unanalyzed 12-month book (total-rows bound) |

The plan test cannot see a dropped filter on a key lookup (P6's form) or on a join whose other tables carry the filter (rawRead): those
read no foreign row. The static check covers them.

## Timings (median ms; `bench/` half share, 9 rounds, two alternating pairs; `diag/` Persona 1's own book, 3 runs)

| Page | half share, analyzed: parent → C3 | Persona 12 mo, unanalyzed | Persona 12 mo, analyzed | Persona 24 mo, unanalyzed | Persona 24 mo, analyzed |
|---|---|---|---|---|---|
| Dashboard | 54.2, 54.5 → 71.4, 70.5 (**+16.6**) | 67 → 40 | 30 → 30 | 114 → 58 | 30 → **38** |
| General Ledger | 16.6, 16.7 → 17.6, 17.7 (+1.0) | 657 → 11 | 14 → 13 | 50 → 13 | 16 → 14 |
| Register | 15.8, 15.8 → 19.0, 19.1 (**+3.2**) | 11 → 7 | 8 → 8 | 8 → 6 | 8 → 8 |
| Transactions | 682, 692 → 133, 136 | 30 → 30 | 240 → 28 | 35 → 22 | 238 → 31 |
| Transactions ?posted= | 677, 682 → 127, 128 | 24 → 24 | 243 → 23 | 29 → 22 | 241 → 27 |
| Header search (not changed here) | — | 312 → 307 | 12 → 9 | 1241 → 1264 | 12 → 10 |

The within-run spread is 1 to 5 ms, so +16.6 ms (Dashboard) and +3.2 ms (Register) are real. They are a little above backend-238's
+12 and +2.7. dashboard-timing.test.ts (Persona 12 months, unanalyzed, product-posted): 54 ms median on aaaceca70, against 1,330 ms on
c991bd8b4 and 66 ms on the parent.

## Regression on aaaceca70

- tests/db, whole: 253 files, 5,803 passed, 1 skipped, 778 s locally. The CI db job's cap is 15 min.
- tests/layers and tests/ci: 78 files, 2,819 passed.
- Browser: dashboard.spec, dashboard-rows.spec, gl.spec (chart and the register), transactions.spec, search.spec: 104 passed (2.2 min).
- The pages show the same data as on the parent. Every db test that pins a page's figures is green on the build:
  - dashboard-page, dashboard-reads, dashboard-sheet, dashboard-rows, dashboard-recent, dashboard-recent-hand
  - gl-routes, gl-totals, gl-reads-gate
  - posting-list, manual-entry-reads
  - review-reads-pin: openings and adjustments; the expected values were written from the rules and passed on c991bd8b4's reads before the rewrite.

## Open

- Criterion 3: Dashboard +16.6 ms and Register +3.2 ms at the half share, analyzed (Principal).
- Follow-ups: POLY-244, the register's per-row lookup (bound own × 26 in KNOWN); header search on an unanalyzed book (305 to 1,264 ms,
  `diag/README.md`). C3 rewrote adjustmentMatches, openingsBefore and the chart sums, so their older loops pass the bound now.
