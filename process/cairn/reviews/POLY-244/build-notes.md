# POLY-244 build notes (backend-lead)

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
