---
id: POLY-244
title: Page reads: older loops over own rows
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [ledger, performance]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/259
created: 2026-12-16
updated: 2026-12-17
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
- [x] Each read above is fixed, or ruled acceptable with its numbers. Items 1–7, each with a test and a plant (validation.md @ 77e7dea0a).
- [x] The named list in page-reads-plan.test.ts is empty, or each entry left has a reason. `KNOWN = []`; `tests/db/page-reads-plan.test.ts`.
- [x] Search on a large book without statistics stays under 1 s. 135.6 ms at 100,000 lines; `tests/db/search-unanalyzed.test.ts`, `tests/db/dashboard-hand-book.test.ts`, `tests/db/search-ties.test.ts`.
- [x] The Dashboard is measured on a book larger than POLY-238's, with its time against the 2 s budget. 539 ms before ANALYZE, 386 after, at 100,000 lines; `tests/db/dashboard-hand-book.test.ts`.
- [x] The chart read is under 150 ms at 100,000 lines, for a manager and a viewer. Manager 98 ms, viewer 88 ms; `tests/db/chart-one-pass.test.ts`.
- [x] The loser of two ungroups at once always gets `already_corrected`. `tests/db/ungroup-race.test.ts`.
- [x] The two tests that failed on timing in POLY-190's CI run 50014414929 no longer depend on it: `tests/db/step-up-reauth.test.ts` T2 (computes a one-time code twice) and `apps/web/tests/e2e/search.spec.ts` SC5 (c) "slow answers". T2 computes its code once; SC5 (c) counts fetches in the page (5 of 5 green; plant red).

## The lead's plan (Standard tier, 2026-12-17; it stands in place of a ruling)

Grant: the Principal's overnight grant of 2026-12-17 covers this issue, and its merge when reviews, tests and CI are green. No accepted risk: one that comes up leaves the PR open.

1. **Register link.** Replace the "or" across two columns with one lookup per column, each on its own index. Same rows, same order, same link when both exist. `page-reads-plan.test.ts` loses its named exception.
2. **Search without statistics.** Find the plan that goes wrong at 12, 24 and 48 months (POLY-238's diag harness), and fix it in the query's form or in the read's transaction-local settings. Under 1 s at 48 months, and no slower with statistics (10 ms). No ANALYZE by the app, no new privilege.
3. **Read settings everywhere.** The POLY-238 settings apply to every ledger read on `/api/v1/entities/[id]` and on the Custodial accounts, Connections, Rules and Export pages. One shared entry point, and a layer test that lists the read routes and goes red on a new one without it. Write transactions do not get them.
4. **`LIVE`** can only be called with its entity filter in it.
5. **Chart read.** The two manager-only checks share the balances' one pass over `journal_line`. Under 150 ms at 100,000 lines for a manager and for a viewer; the same answers as before, compared row by row on a seeded book.
6. **Ungroup race.** Before `ungroup_groups`, the loser finds out that the entry is already reversed and answers 409 `already_corrected`. A race test with two sessions, held at the lock, not by sleeping.
7. **Dashboard on larger books.** Measure only: 48 months and 100,000 lines, with and without statistics, against the 2 s budget. Over 1 s, stop and tell the lead.
8. **The two timing tests**, fixed in the test. SC5 (c): first show whether two requests are ever outstanding in the page, or whether the watcher counts an aborted one late. A fault in the page is fixed in the page.

**Out of scope:** a migration or a new index (stop and ask the lead), and anything on screen.

**Measurements** go in `process/cairn/reviews/POLY-244/`: parent and build, same machine, same seed, at least 10 runs, medians. CI bounds are on counts of rows or buffers, not on milliseconds.

**Who:** backend-lead builds (a), qa-engineer writes the tests and measures (b), seceng reviews the build once (c), loop-helper keeps records and watches CI (d). No architect.

## Comments

### @team-lead — 2026-12-17

Feature started. Branch: `feature/poly-244-page-reads-speed`. Standard tier; the lead's plan is in the body.

### @team-lead — 2026-12-17

PR opened: https://github.com/richmosko/polycarpic/pull/259. Closes when it merges.
