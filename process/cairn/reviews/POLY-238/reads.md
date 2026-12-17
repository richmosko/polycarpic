# POLY-238: the reads behind the Dashboard, General Ledger and Transactions pages

qa-engineer, 2026-12-17, on the parent `e13260198`. Derived from what the loads ran, not from reading: `tests/db/page-reads-plan.test.ts`
with `QA_PAGE_READS_OUT` recorded every statement any pg client sent during the real root layout load and the page's load (streamed
promises settled), with the source line that sent it, and planned each read of a public table with `EXPLAIN (ANALYZE, FORMAT JSON)` in
the page's own transaction just before it ran. Pages: `/dashboard`, `/general-ledger` (chart tab), `/general-ledger/accounts/[id]`
(an account's register, the cash account), `/transactions` and `/transactions?posted=<id>`, as the entity's manager.

Fixtures (`tests/db/helpers/page-reads.ts` `pageWorld`): the page's entity; a second entity the caller holds a viewer seat in, as large
(the policy shows it, the page's filter leaves it out); three foreign entities with no seat. Sizes: **small share** own 300 posted + 30
waiting of 3,300 foreign; **half share** own 4,500 + 450 (Persona 1's ten years) of 4,500 foreign; **small instance** own 20 + 5 of 20.

A plan **fails** when a node on raw_transaction, draft, journal_entry or journal_line is a Seq Scan, or reads in one loop more rows than
the page's entity holds there (whole table = `seq <table> <rows read>`). "Missing filter" is the static scan
(`tests/layers/poly-238-page-filter.test.ts`): aliases in the statement with no `<alias>.entity_id = ${entityId}::uuid` of their own.

## The reads (45 source sites read a public table; 32 of them read one of the four tables)

| Source (sent from) | Called by | Pages | Missing filter (static) | Small share | Half share | Small instance |
|---|---|---|---|---|---|---|
| ledger/dashboard.ts:71 classSums | netWorth | D | e, a | ok | ok | seq journal_line |
| ledger/dashboard.ts:106 netWorth (first date) | load | D | r (NOT EXISTS) | ok | ok | seq journal_entry |
| ledger/dashboard.ts:132 netWorthSeries (×2, 1m and 1y) | load | D | e, a | ok | ok | seq journal_line |
| ledger/dashboard.ts:168 balanceSheet | load | D | c, e | **seq journal_entry** | **seq journal_entry** | seq journal_entry, journal_line |
| ledger/custodial.ts:267 natureTotals | accountGroups | D | e | ok | ok | ok |
| ledger/dashboard.ts:242 accountGroups (+NATURE_LISTED) | load | D | c, e; NATURE_LISTED c | ok | ok | ok |
| ledger/dashboard.ts:291 liabilityAccounts (+CARD_LEAVES) | load | D | c, e; CARD_LEAVES c | ok | ok | ok |
| ledger/dashboard.ts:337 rowSeries (×2) | load | D | o, ol, oe, e | **seq journal_entry** | **seq journal_entry** | seq journal_entry, journal_line |
| ledger/dashboard.ts:400 lastFed | load | D | b, b, k | ok | ok | ok |
| posting/recent.ts:47 recentActivity | load | D | d | ok | ok | seq draft, raw_transaction |
| ledger/dashboard.ts:441 recentHandEntries (+LIVE, RECENT_COUNTED) | recentActivity | D | e, l; LIVE r | ok | ok | seq journal_entry, journal_line |
| ledger/reads.ts:106, :110 entrySummaries | recentActivity, postedRows | D, T | none | ok | ok | seq journal_entry; seq journal_line |
| ledger/chart.ts:378 chartTree (tree) | load | GL | none | ok | ok | ok |
| ledger/chart.ts:400 chartTree (tax codes) | load | GL | t: global table, no entity_id (exception) | ok | ok | ok |
| ledger/reads.ts:74 postableAccounts (tree) | chartTree, reviewList | GL, T | none | ok | ok | ok |
| ledger/chart.ts:408 chartTree (balance held) | load | GL | none | ok | ok | seq journal_line |
| ledger/chart.ts:416 chartTree (used) | load | GL | l, d, r, m (EXISTS) | ok | ok | seq journal_line |
| ledger/chart.ts:425 chartTree (has lines) | load | GL | l (EXISTS) | ok | ok | seq journal_line |
| ledger/manual-reads.ts:374 liveOpenings | chartTree | GL | e, l | ok | ok | seq journal_entry, journal_line |
| ledger/chart.ts:434 chartTree (feed ranges) | load | GL | none | ok | ok | ok |
| ledger/gl-reads.ts:128 chartBalances | chartTree | GL | e | ok | ok | seq journal_entry, journal_line |
| ledger/manual-reads.ts:65 entryAccounts | GL load, reviewList | GL, T | none | ok | ok | ok |
| ledger/gl-reads.ts:190 accountRegister (account) | load | R | k | ok | ok | ok |
| ledger/gl-reads.ts:221 accountRegister (lines) | load | R | e | ok | ok | seq journal_entry, journal_line |
| posting/list.ts:341 reviewList (counts) | load | T | none | ok | ok | seq raw_transaction |
| posting/list.ts:347 reviewList (last import) | load | T | none | ok | ok | ok |
| ledger/manual-reads.ts:358 manualEntryCount | reviewList | T | e | ok | ok | seq journal_entry |
| posting/list.ts:125 forReviewRows (rawRead) | reviewList | T | r, p, n, b, c, d (filter is in the `where` fragment) | ok | ok | seq draft, raw_transaction |
| posting/reads.ts:23 rulesOf | forReviewRows | T | s | ok | ok | seq raw_transaction |
| posting/reads.ts:17 categoryMapsOf | forReviewRows | T | none | ok | ok | ok |
| ledger/reads.ts:91 lockedLegAccounts | forReviewRows | T | a, x | ok | ok | ok |
| ledger/reads.ts:134 inactiveAccounts | forReviewRows | T | none | ok | ok | ok |
| ledger/reads.ts:64 accountPaths (tree) | forReviewRows | T | none | ok | ok | ok |
| ledger/review-reads.ts:12 adjustmentMatches | forReviewRows | T | p, a, l, e, x | ok | ok | seq journal_entry, journal_line, raw_transaction |
| ledger/review-reads.ts:32 openingsBefore | forReviewRows | T | p, a, l, o, x | ok | ok | seq journal_entry, journal_line, raw_transaction |
| ledger/review-reads.ts:56 heldInfo | forReviewRows | T | f, f, p | ok | ok | seq raw_transaction |
| posting/list.ts:237 postedRows (rawRead) | reviewList | T | as rawRead | ok | ok | seq raw_transaction |
| posting/list.ts:240 postedRows (the ?posted= row) | reviewList | T posted | as rawRead | ok | ok | not run |
| ledger/manual-reads.ts:277 entryTrails (parents) | postedRows | T | d | ok | ok | seq draft, journal_entry |
| ledger/manual-reads.ts:341 bankLinesOf | postedRows | T | none | ok | ok | seq journal_line |
| ledger/manual-reads.ts:178, :189 manualEntries (+LIVE) | manualRows | T | e, e; LIVE r | ok | ok | seq journal_entry |
| ledger/manual-reads.ts:245 linesFor | manualEntries | T | none | ok | ok | seq journal_line |
| tenancy/entities.ts:99 listMyEntities | auth/web myShell, D load | all | user-scoped by design | ok | ok | ok |

D Dashboard, GL General Ledger chart, R register, T Transactions. Rows with no four-table read are listed for completeness.

**Whole-table scans: 2 reads at every size** (balanceSheet and rowSeries scan journal_entry whole: the `e` join carries no entity
filter; 3,605 / 13,505 / 66 rows read for 330 / 4,501 / 21 own). **26 more at the small instance only** (28 sites fail there), where the planner picks a Seq Scan
on its own statistics; the settings are what removes those. No read reads a foreign row at the small or half share except those two.

Statements that read no public table (definers and session set-up, out of the four-table rule): `app.enter_session` (every withSession),
`pg_current_xact_id_if_assigned`, `app.my_entity_members` (tenancy/entities.ts:132, list.ts:209 memberNames), `app.my_second_step` and
`app.recent_auth_ok` (auth second-step.ts:44, :47), `app.my_offers` (tenancy/offers.ts:141), `app.has_role` gates (chart.ts:373,
gl-reads.ts:81, posting/reads.ts:9). hooks.server.ts's own session read and provisioning run before any load and are not in this list;
the write-transaction test drives them through the real hooks.

## Baseline timing (parent e13260198, Persona 1 half share, 1 warm-up + 9 rounds, ms)

| Page | median | min | max |
|---|---|---|---|
| Dashboard | 50.1 | 49.5 | 52.2 |
| General Ledger (chart) | 15.8 | 15.4 | 16.5 |
| Register | 14.4 | 13.9 | 14.8 |
| Transactions | 645.2 | 623.2 | 676.6 |
| Transactions ?posted= | 644.0 | 636.8 | 648.4 |

Harness: `process/cairn/reviews/POLY-238/bench/` (its own vitest config; never in CI). Re-run on the build and on the parent back to back.

## Tests and their red

- `tests/db/page-reads-plan.test.ts` (serial, ops area): 15 plan tests (5 pages × 3 sizes) and 15 settings tests; on the parent 22 red
  (every settings test, the Dashboard plan at all sizes, every plan at the small instance). Two guards green on the parent by design:
  pooled connections at their defaults after every page, and no write transaction (bank post, hand entry, a request through the hooks)
  running with the settings. Shown red on the build by plants: drop one `e.entity_id = ${entityId}::uuid` (balanceSheet; and one
  Transactions read) → plan test red at small and half share; remove the settings call → settings tests and small-instance plans red;
  make the call session-level (`set_config(…, false)`) → pool test red; call it in withSession for every transaction → write test red.
- `tests/layers/poly-238-page-filter.test.ts`: 61 table reads in the listed functions lack their own filter on the parent. Plants are in
  the file (join on another alias's entity_id, correlated subquery, another variable).
- Fixture time (local): small share 2.6 s, half share 5.9 s, small instance 1.2 s, plus about 7 s for the probe world and runs: the file
  took 22.7 s locally.
