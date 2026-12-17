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
