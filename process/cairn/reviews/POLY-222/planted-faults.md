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

Filled at the first green build: each guard isolated, each plant reaching the guard it tests.

| # | Guard | Plant | Test that goes red | Result |
|---|---|---|---|---|
