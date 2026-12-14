# POLY-222: acceptance map and planted faults (qa)

Against `ruling.md` @ `c3ba985c` and `seceng-conditions.md` @ `e037153a`. Test files: `tests/db/ungroup-{import,route-drafts,routes,reads,cut,catalog}.test.ts`, `packages/ledger/src/pair.test.ts`, the edits in `tests/db/correct-import-{guards,catalog}.test.ts`, `tests/db/pgtap/11_poly_app_grants.sql`, `apps/web/src/lib/api/{manual,openapi}-contract.test.ts`; e2e `apps/web/tests/e2e/ungroup.spec.ts` follows the frontend seam.

## Acceptance criteria → tests

| AC | Criterion | Tests |
|---|---|---|
| 1 | Ungroup in one step, one entry per bank transaction or per chosen group | `ungroup-import` "3-row entry", "chosen grouping"; `ungroup-routes` 201; e2e (Ungroup dialog, D3 opening state) |
| 2 | Original reversed; every bank transaction tied to exactly one live entry; none on a reversed entry or back in For review | `ungroup-import` "3-row entry" (statuses posted), trap 9; `ungroup-route-drafts` X4 rows (trap 11, SC2); `correct-import-guards` X5 step 4 removed |
| 3 | No bank line changes; reconciled balance the same | `ungroup-import` "bank lines … byte for byte", trap 1, trap 7, trap 8 (live and book per account, `verify_chain` ok), trap 9 (raw rows unchanged) |
| 4 | Every resulting entry balances; no category yet posts against Suspense | `ungroup-import` "Suspense … balances", transfer (Q6, trap 14); `ungroup-routes` zero-sum group 422 |
| 5 | Trail: each result shows what it came from, each original what replaced it | `ungroup-reads` "the trail after an ungroup" (replacedBy, both directions), "1→1 … length one"; viewer read (trap 13, SC7) |
| 6 | seceng rules the guard changes before the build | `seceng-conditions.md` @ `e037153a`; each SC1–SC9 test below is shown red on its plant |
| 7 | Screens designed first, phone width and refusal states | DESIGN `ungroup-entry.html`; e2e `ungroup.spec.ts` (refused-generic, disabled-with-reason, 390 px) |

## Conditions → tests

| Condition | Tests |
|---|---|
| SC1 (mover checks) | `ungroup-route-drafts` steps 1–5, one row per check, each with the exact SQLSTATE and text and "no draft left E" |
| SC2 (X4 premise) | `ungroup-route-drafts` "X4 still holds" (after V, between two routes, a route leaving one behind) |
| SC3 (definer catalog) | `correct-import-catalog` (28 definers; only `route_import_drafts` updates `draft`; planted second mover); `ungroup-catalog` (shape, EXECUTE poly_app and owner only, no dynamic EXECUTE) |
| SC4 (pairing) | `pair.test.ts`; `ungroup-import` "the product's own posting" (payeeOf) and "a different cleaner" |
| SC5 (1→1) | `ungroup-routes` "/correct still refuses draftIds"; `correct-import*` stay green on the routed path |
| SC6 (answers) | `ungroup-routes` 404 set, 403, P7 byte-identical 422, "code and group only" |
| SC7 (viewer) | `ungroup-reads` viewer row |
| SC8 (log) | `ungroup-routes` log line |
| SC9 (restore, X5 diff) | `ungroup-catalog` "steps 1–2 byte for byte 0056's"; restore by the drill's run |

## Planted faults

Run by a scratch runner: one edit, the named files run, the edit restored from git. Plants on `2413df58` (build `d9754704`); SC13–SC15 and M3b on `ee2c7509`. "Red" means the named test failed on its own assertion.

| # | Guard | Plant | Test that goes red | Result |
|---|---|---|---|---|
| M1 | mover step 1 | session check removed | route-drafts "non-session marker", "no marker" | red 2/25 |
| M2 | step 2 created_txid | term dropped | route-drafts "successor committed in an EARLIER transaction" | red 1/25 |
| M3 | step 2 replaces IS NOT NULL | term dropped | none at first; added (asserts the definer's exact text) "an import entry written in this transaction that replaces nothing" | **green, test gap closed**: red 1/26 on `ee2c7509` |
| M4 | step 2 reverses IS NULL | term dropped | none | green: equivalent mutant (seceng §9 @ eddba962) |
| M5 | step 2 source_ref = 'import' | term dropped | route-drafts "marked other than import" | red 1/25 |
| M6 | step 3 has_role | term dropped | route-drafts "a viewer's marker" | red 1/25 |
| M7 | step 3 seat_locked | term dropped | none | green: equivalent mutant (seceng §9 @ eddba962) |
| M8 | step 4 | check removed | route-drafts NULL, empty, 201, NULL element, duplicate | red 5/25 |
| M9 | step 5 entity_id = v_entity | term dropped | none | green: equivalent mutant (seceng §9 @ eddba962; entry_id = v_original plus the composite FK refuses a foreign draft) |
| M10 | step 5 entry_id = v_original | term dropped | route-drafts live entry, another original, routed twice | red 3/25 |
| M11 | step 5 count | compare removed | route-drafts six step-5 rows | red 6/25 |
| SC10a | X5 steps 3–4 | UPDATE put back (postconditions neutered) | ungroup-import trap 3, route-drafts positive, catalog, correct-import-catalog | red 27/81 |
| SC10b | X5 step 1 | check removed | correct-import-guards S1 row; ungroup-catalog byte diff | red 2/33 |
| SC10c | X5 step 2 | check removed | correct-import-guards X5a rows (3); ungroup-catalog byte diff | red 4/33 |
| T6 | partial index | predicate `source_ref <> 'import'` (postcondition neutered) | ungroup-catalog indexdef row | red 1/9 |
| SC11 | pairing memo | memo dropped from the key | ungroup-import "different cleaner"; routes trap 2, "code and group only" | red 3/30 |
| SC4 | one cleaner | route passes identity, not payeeOf | ungroup-import "product's own posting" | red 1/12 |
| SC5 | 1→1 routes all | all drafts but one | correct-import*, correct-import-routes | red 15/22 |
| SC12a | focus read entity term | dropped (list.ts:240) | ungroup-cut SC12 row, on "the load with B's focused id resolves" (the load rejects) | red 1/3 (seceng §9 @ eddba962; the TypeError red is no longer counted) |
| SC12b | focus and summary reads' entity terms | both dropped (list.ts:240, reads.ts:99) | ungroup-cut SC12 row, on "no B row" | red 1/3 |
| A1.2 | cut group read whole | extra read off | ungroup-cut both trap-15 rows | red 2/3 |
| D10 | sibling read | replacedBy [] | ungroup-reads three rows | red 3/4 |
| SC13 (viewer) | replacedBy keys | actorId added to the sibling object | ungroup-reads viewer row and two shape rows | red 3/4 |
| T10 | zero-sum group | ledger check off | ungroup-routes zero-sum row (the database refuses: 500) | red 1/18 |
| SC13 | definers.json | mover entry renamed | feed-catalog, pgtap definer rows | red 5/83 |
| SC14 | gate-check app_execute | mover line swapped | gate-check rows | red 6/309 |
| SC15 | poly_app's poly_journal set | sixth function granted (check_draft_entry_live) | ledger-chain-grants exact-set row | red 1/34 |
| SC3 | one draft mover | second definer, in-test rolled-back plant | correct-import-catalog planted row | red on every run |
| SC8 | entry_count | the next run (unit) | log.test | pending |
