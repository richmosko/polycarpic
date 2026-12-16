# POLY-225 validation (qa-225) — DRAFT

Sources: ruling.md @ c5a0a87f5 with the §6 clarifications (b27425256, b26fe5721, dfe8da894, cbdef5e95); security.md SC1–SC8.
Each guard is shown red on its own planted fault, then the plant is edited back (never committed). A plant counts only when the test
named for it goes red with the expected message, and the same file is green again after the edit back.

## Planted faults

| # | Guard | Plant (where, what) | Red expected in | Result |
|---|---|---|---|---|
| P1 | SC5 per account | `search-slots.ts` `free()`: `perAccount + 99` | `search-slots.test.ts` "runs one at a time per account…" | red, 4 tests (local, build 7ff32654c) |
| P2 | SC5 process queue | `search-slots.ts`: `processWaiting + 99` | `search-slots.test.ts` "with 3 running and 20 waiting the next is busy" | red, 1 test |
| P3 | SC5 (a) abort | `search-slots.ts` `onAbort`: never leaves the queue | `search-slots.test.ts` "its fn is never called…", "…frees its waiting place" | red, 2 tests |
| P4 | SC5 process cap | `search-slots.ts` `free()`: `process + 99` | `search-slots.test.ts` "a 4th account waits while 3 run" | red, 2 tests |
| P5 | SC7 no bank memo | `packages/ledger/src/search.ts`: select `r.memo` | `tests/layers/poly-225-search-sql.test.ts` | red, 1 test |
| F1 | SC1 bound array | `packages/ledger/src/search.ts`: drop `entity_id = ANY(…)` from the posted statement, with `qa_plant_open` USING (true) policies | `search-rls.test.ts` SC1 cases; `search-timing.test.ts` plan shape | pending |
| F2 | SC1 Journal ID | the Journal ID statement without the array, under the plant | `search-rls.test.ts` "SC7: F's Journal ID answers byte-equal…" | pending |
| F3 | SC2 early return | `packages/posting/src/search.ts`: no return on an empty entity list | `search-rls.test.ts` "no visible entity (composer…)" | pending |
| F4 | 0043 locked seat | `app.visible_entities()` re-created without the `seat_locked` clause | `search-rls.test.ts` "L's locked seat in A…" | pending |
| F5 | SC1 policy pin | pgTAP: `CREATE ROLE pin_grp; GRANT pin_grp TO poly_app;` and a USING (true) SELECT policy TO pin_grp on journal_line | `pgtap/02_rls_catalog.sql` SC1 set_eq | pending |
| F6 | §1 simple config | `to_tsquery('english', …)` in the posted statement | `search-reads.test.ts` match cases ("the", "roasts") | pending |
| F7 | SC3 no full-text index | `0062_search.sql`: `CREATE INDEX … USING gin (payee_search)` | `search-migration.test.ts` "no full-text index" | pending |
| F8 | SC3 payee frozen | `0062_search.sql` compare also drops `'payee'` | `search-migration.test.ts` "an UPDATE of payee … is still 42501" | pending |
| F9 | SC8 tokens | the composer passes the raw `q` to `to_tsquery` | `search-tsquery.test.ts` corpus and random strings | pending |
| F10 | SC4 log | the route logs `q` in `search.done` | `search-routes.test.ts` canary cases | pending |
| F11 | SC5 route | the route calls the composer without `searchSlots.run` | `search-cost.test.ts` per-account cases | pending |
| F12 | §3 timeout local | `set_config('statement_timeout', '3000', false)` | `search-cost.test.ts` "no connection keeps 3s"; `search-rls.test.ts` statement order | pending |
| F13 | SC4 browser | the dialog writes `?q=` with `history.replaceState` | `search.spec.ts` SC4 canary | pending |

## Suite results

| Run | Sha | Result |
|---|---|---|
| search db files + pgtap + posting-post + export-lists | 3585fb870 | 254 passed |
| `search.spec.ts` (1280, 390) | 298c854be | 23 passed |
| every tests/db file (this loop adds migration 0062) | final sha | pending |

## Open

- search-timing: 79 s locally, nearly all fixture load (200,000 foreign posted rows). A count of 50,000 is with seceng-225, on the
  condition that F1 is red at that count.
