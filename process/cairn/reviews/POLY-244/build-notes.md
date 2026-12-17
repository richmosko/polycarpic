# POLY-244 build notes (backend-lead)

## Item 1: register link

The link is two lookups, one per column, each served by one of the two existing indexes: a reversal's original by `journal_entry_pkey`,
an original's reversal by `journal_entry_reverses_entry_id_key`. No index was added. The two conditions exclude each other on
`r.reverses_entry_id`, so at most one lookup returns a row and the link is the one the "or" gave.

## Item 2: header search on a book without statistics

**Expectation before the run (written before any plan was read).** The slow statement is `searchPosted` (packages/ledger/src/search.ts),
as POLY-238's diag named it. In its `unit` CTE the bank arm keeps a row when
`r.payee_search @@ q OR EXISTS (SELECT 1 FROM me WHERE me.entity_id = d.entity_id AND me.id = d.entry_id)`. An EXISTS under an OR cannot be
pulled up into a semi-join, so it stays a correlated SubPlan. `me` is referenced twice, so it is a materialized CTE. The planner can hash the
subplan only when its estimate of outer rows makes hashing cheaper. Without statistics it guesses few posted bank rows and picks the per-row
form, so the CTE Scan over `me` runs once per posted bank row (rows × |me|). With statistics it hashes the subplan once, which would explain
10 ms. Expected sign in the plan: `SubPlan` (not `hashed SubPlan`) under the bank arm, with `CTE Scan on me` loops ≈ posted bank rows.

**Fix, if the plan agrees:** split the OR into two arms that each have an index or a join to use: payee matches, and bank rows joined to
`me`, combined with UNION (a row that matches both is kept once, as the OR kept it). No change to the rows, their order, the totals or the
entity filters. To be confirmed or replaced by the plan.

**What the parent's plans show** (qa-244's `diag/parent-{12,24,48}/search-register-plans-before.json`; my expectation above was wrong).
Every estimate is 1 row. Two statements go wrong, and neither is the EXISTS over `me` (that subplan ran once):

- `searchPosted` at 12 and 24 months: the planner puts the live `journal_entry j` outer (1,328 rows at 24 months, read by
  `reverses_entry_id IS NULL`) and the whole `unit` arm inner, unparameterized, so the arm runs once per live entry: raw_transaction
  1,328 × 1,328 loops and draft 1,763,584 lookups (1,275 ms). At 48 months the same statement drives from `unit` and takes 3 ms.
- `decorate` at 48 months: `journal_line l` outer (the entity's 5,256 lines, one loop), and `journal_entry e` inner, by the
  `(entity_id, journal_number)` index with `id = ANY(<returned ids>)` as a filter: 2,628 entries read per line (852 ms).

**Cause:** the plan, not statistics alone. Each is a join of two table reads whose inner side does not depend on the outer row, so a
wrong 1-row guess repeats a whole read per row. The query's form can rule that out without statistics.

**Fix (query form only; no setting, no index):** each set is read once. `searchPosted`: `unit` is MATERIALIZED, and each unit's entry is
looked up by key in a `LATERAL … OFFSET 0` (pkey or `(entity_id, id)`), with `live` inside the lookup; the hand entries' debits come from
one pass over the lines of `me`'s entries (`entry_id = ANY(ARRAY(SELECT id FROM me))`), joined back, in place of a correlated sum per entry.
`decorate`: entries, lines, accounts and custodial accounts are each a MATERIALIZED set read by the returned ids, then joined. Same rows,
same order, same totals; every table read keeps its own `entity_id = ANY(<bound array>)` (tests/layers/poly-225-search-array green).

**Measured on the build** (`diag/search/`, Persona 1's book alone, 10 runs, medians, ms; parent from qa-244's `diag/parent-*/times.json`, same
machine, same day):

| Months | word | parent, no statistics | build, no statistics | build, after ANALYZE |
|---|---|---|---|---|
| 12 | che | 326 | 10.8 | 8.8 |
| 24 | spo | 1,320 | 15.5 | 15.5 |
| 48 | spo | 845 | 15.1 | 15.0 |

Each run checks that the answer is the same with and without statistics. tests/db/search-unanalyzed, search-timing (index entries now
counted), search-cost, search-reads, search-routes and search-rls are green on the build.

**The hand-entry side, on POLY-206's 100,000-line book** (40,000 hand entries "bench <i>", no bank rows; `diag/search-lines/`, which plans
f64378ee2's form from a copy beside the build's). On f64378ee2 "ben" (every entry) took 46.5 s and the route answered 503 at its 3 s
timeout. The plan: the hand arm joined each of the 40,000 matching entries to `hs`, the materialized debit sums, by a nested loop that
scanned all of `hs` per entry (40,000 × 40,000 rows, 1.6 × 10⁹ removed by the join filter, 132 s under EXPLAIN); and building `hs` read the
entity's lines once but tested each against a 40,000-id array, element by element (3.1 s). The cost is the plan, not the number of matches.

**Fix (query form only, one statement):** a hand entry's sum orders units only after date, journal number and label. `top` takes the
units by those three keys, `FETCH FIRST <limit> ROWS WITH TIES`, so it holds every unit that can reach the limit; the sums are read for
`top`'s hand entries only (`entry_id = ANY(<their ids>)`, one pass); the full order and the limit apply last. The hand arm reads each
matching entry by its key from `me`. Bank rows match `me` by `d.entry_id IN (SELECT id FROM me)`, uncorrelated, which the planner can hash.
Ties: `journal_number` is unique per entity, and a hand entry is one unit, so two hand units tie on the three keys only across entities;
within one entity only bank units of one grouped entry can tie, and they carry their own amounts. qa-244's tie test pins the order.

| 100,000 lines, ms (median) | f64378ee2, no statistics | build, no statistics | f64378ee2, analyzed | build, analyzed |
|---|---|---|---|---|
| searchPosted "ben" (40,000 matches) | 46,542 | 134 | 171 | 124 |
| searchPosted "3999" (11 matches) | 33 | 31 | 22 | 23 |
| route "ben" / "3999" (build; 200 every run) | 503 at 3 s | 144 / 39 | | 136 / 31 |

The build's total and rows equal f64378ee2's for both words, before and after ANALYZE (the harness asserts it). Persona books on the build,
no statistics / analyzed: 12 months 11.0 / 12.6 to 13.8, 24 months 15.6 / 14.1, 48 months 15.3 / 15.2. At 12 months analyzed the earlier
build read 8.8; `searchPosted` takes 0.8 ms in both runs, and the difference is in the route's spread (9.7 to 19.7 ms within one run).
tests/db: dashboard-hand-book (search "hand" on 2,000 entries, red on f64378ee2) and every search-* file are green on the build.

## Dashboard on a 100,000-line book without statistics (lead's addition)

**Plan (qa-244, parent 5beba4a6c):** `recentHandEntries` 44,437 ms; every other Dashboard statement ≤ 110 ms. 40,000 live hand entries,
each one's lines looked up by a BitmapAnd of `journal_line_entry_id_line_no_key` (2 rows) and `journal_line_account_idx` on the
constant entity (100,000 index entries per loop), all before the Sort and the LIMIT of 5. Same class as POLY-238's F1: a lookup that
re-reads the entity's rows per outer row.

**Why each lookup read the whole entity's lines.** The lookup has two indexable conditions: `entry_id = e.id` on
`journal_line_entry_id_line_no_key`, and `entity_id` on `journal_line_account_idx`, both as our constant and as the row-security policy's
`entity_id = ANY((SELECT app.visible_entities()))`. With no statistics the planner takes both as selective and ANDs the two bitmaps; the
entity side matches every line of the entity, every loop. Taking our constant out of the text would not help: the policy's condition is
indexable too. No form of the per-entry lookup is safe.

**Forms measured** (`diag/hand/`, 100,000 lines, 40,000 hand entries, no statistics; far = no hand entry has a counted line, near = all do):

| Form | far: ms | far: line rows / index entries | near: ms | near: line rows / index entries |
|---|---|---|---|---|
| A: walk newest first, stop at the limit | 43,316 | 80,000 / 4,000,080,000 | 30.8 | 10 / 500,010 |
| B: A, the lines read in line order | 43,735 | 80,000 / 4,000,080,000 | 30.9 | 10 / 500,010 |
| C: counted lines first, entries by key, winners' lines in one pass | **3.2** | 0 / 0 | **57.6** | 140,000 / 100,000 |

Each form's rows equal `recentHandEntries`' own (the harness checks). A fails the far case, and its near case reads 5 × the entity's index (over
qa's 4 × own bound). **C is built:** one read of the lines on counted accounts (`journal_line_account_idx`, entity and account), each
candidate entry by `journal_entry_pkey` (1 row a loop), the newest live hand entries up to the limit, then the winners' lines by
`entry_id = ANY(<their ids>)`, one loop. Its cost grows with the lines on counted accounts (bank lines included), once each, not with
entries × lines. tests/db/dashboard-hand-book (near and far, as loaded and analyzed) and page-reads-plan are green on it.
