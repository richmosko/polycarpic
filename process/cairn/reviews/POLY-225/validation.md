# POLY-225 validation (qa-225)

Sources: ruling.md @ c5a0a87f5 with the §6 clarifications (b27425256, b26fe5721, dfe8da894, cbdef5e95); security.md SC1–SC8.
Each guard is shown red on its own planted fault, then the plant is edited back (never committed). A plant counts only when the test
named for it goes red, and the tree is clean again after the edit back. P1–P5 ran on build 7ff32654c, F1–F13 on 0cc8e819d.

## Planted faults

| # | Guard | Plant (where, what) | Red in | Result |
|---|---|---|---|---|
| P1 | SC5 per account | `search-slots.ts` `free()`: `perAccount + 99` | `search-slots.test.ts` "runs one at a time per account…" | red, 4 |
| P2 | SC5 process queue | `search-slots.ts`: `processWaiting + 99` | `search-slots.test.ts` "with 3 running and 20 waiting the next is busy" | red, 1 |
| P3 | SC5 (a) abort | `search-slots.ts` `onAbort`: never leaves the queue | `search-slots.test.ts` "its fn is never called…", "…frees its waiting place" | red, 2 |
| P4 | SC5 process cap | `search-slots.ts` `free()`: `process + 99` | `search-slots.test.ts` "a 4th account waits while 3 run" | red, 2 |
| P5 | SC7 no bank memo | `packages/ledger/src/search.ts`: select `r.memo` | `tests/layers/poly-225-search-sql.test.ts` | red, 1 |
| F1 | SC1 bound array | `packages/ledger/src/search.ts`: `entity_id = ANY(…)` dropped from the four parts of the posted statement | `search-rls.test.ts` SC1 cases under the USING (true) plant (6, incl. seceng's linked-leg case and the statement pin); `search-timing.test.ts` plan shape (3, Seq Scan on journal_entry) | red, 9 |
| F2 | SC1/SC7 Journal ID | the Journal ID statement without the array | `search-rls.test.ts` "SC7: F's Journal ID answers byte-equal…" | red, 1 |
| F3 | SC2 early return | `packages/posting/src/search.ts`: both returns on an empty list (visible, entities) removed | `search-rls.test.ts` "no visible entity (composer…)" | red, 1 |
| F4 | 0043 locked seat | `app.visible_entities()` without `AND NOT app.seat_locked(…)` | `search-rls.test.ts` "L's locked seat in A…" | red, 1 |
| F5 | SC1 policy pin | as superuser before 02: role `qa_pin_grp` granted to poly_app, a USING (true) SELECT policy TO it on journal_line; dropped after 02 | `pgtap/02_rls_catalog.sql` SC1 set_eq and the visible_entities qual check | red, 2 |
| F6 | §1 simple config | `to_tsquery('english', …)` in the ledger statements | `search-reads.test.ts` "roasts", "the", custodial name and institution | red, 3 |
| F7 | SC3 no full-text index | `0062_search.sql`: `CREATE INDEX … USING gin (payee_search)` | `search-migration.test.ts` "no index of any kind names a *_search column…" | red, 1 |
| F8 | SC3 payee frozen | `0062_search.sql`: the compare also drops `'payee'` | `search-migration.test.ts` payee 42501, replica mode, body equals 0040's | red, 3 |
| F9 | SC8 tokens | the composer passes the raw `q` as the tsquery | `search-tsquery.test.ts` corpus and random strings | red, 16 |
| F10 | SC4 log | the route logs the event `search.<first word of q>` | `search-routes.test.ts` search.done fields, 422, 429, 503 canary cases | red, 4 |
| F11 | SC5 route | the route calls the composer without `searchSlots.run` | `search-cost.test.ts` per account, abort, process cap, pool, busy | red, 5 |
| F12 | §3 timeout local | `set_config('statement_timeout', '3000', false)` | `search-rls.test.ts` statement order; `search-routes.test.ts` 503; `search-cost.test.ts` "no pooled connection keeps a 3 s limit" | red, 3 |
| F13 | SC4 browser | the dialog writes `?q=` with `history.replaceState` | `search.spec.ts` SC4 canary ("results shown: href") | red, 1 |
| F14 | Add. 1 settings | `packages/posting/src/search.ts`: first statement sets only `statement_timeout` | `search-timing.test.ts` SC6 cases (Seq Scan on journal_entry, raw_transaction) | red, 8 |
| F15 | Add. 1 array, driving read | `packages/ledger/src/search.ts:119`: `e.entity_id = ANY(…)` dropped | `search-timing.test.ts` SC6 cases (journal_entry read 600 per loop, caller holds 300) | red, 9 |
| F16 | Add. 1 array, join read | `packages/ledger/src/search.ts:125`: `d.entity_id = ANY(…)` dropped | `search-timing.test.ts` SC6 cases (draft) | red, 9 |
| F17 | Add. 1 session SET | `set_config('jit', 'off', false)` | `search-cost.test.ts` "Addendum 1 item 3" (jit off on the next connection) | red, 1 |
| F18 | Add. 1 every read | each of the 16 reads without the array, on the build before 037c3e264 | `tests/layers/poly-225-search-array.test.ts` | red, 16 |

Notes:
- F3: the build returns early at three layers (composer on `visible`, composer on `entities`, each ledger read). Removing one changes no
  result; the plant removes both composer returns, and the unposted statement then runs with an empty array.
- F15/F16: a one-seat caller's array equals the policy's set (`visible_entities()`, which the planner uses as an index condition), so a
  dropped array changes no row read. The fixture also seats the caller as viewer in a tombstoned entity that keeps its rows: the policy
  shows it, the composer's array (`purged_at IS NULL`) leaves it out. The real purge never leaves that state; it is a test device only.
- offers-signup SC 7.3 (owner link) failed once with step_up_required in the full run and passes alone. The file took 12.9 s and
  the step-up window is 300 s, so expiry does not explain it; cause not found. CI runs the same file in the same db-parallel pool.
- F10: the logger keeps only fields that log.schema.json allows, so a `q` in a field is dropped before output. The one free path is the
  event name (any dotted lower-case word), which the plant uses.

## Suite results

| Run | Sha | Result |
|---|---|---|
| search db files + pgtap + posting-post + export-lists | 3585fb870 | 254 passed |
| `search.spec.ts` (1280, 390) | 298c854be | 23 passed |
| `search.spec.ts` + type labels and the foot by the selector's labels | 1c3907a7a | 22 passed, 1 red: one-seat foot; DESIGN @ e63f42b7c rules it plain, repinned, to rerun |
| search db files (7) | 6153c59af | 173 passed, 47 s |
| `search.spec.ts` (1280, 390) | 6153c59af | 23 passed, 1.6 min |
| lint, typecheck, layers (1,348), web unit (1,385) | 710e7010d | all green |
| every tests/db file (this loop adds migration 0062) | 710e7010d | 5,750 passed, 6 failed, 1 skipped; 746 s (db job cap 15 min, within 20%) |
| the 6: five pins 0062 broke (journal tag, three column lists, chain field list), repinned from ruling §2 / §6 @ 4e5864647 (fields-v1.json by backend @ 4d17a67fb); offers-signup SC 7.3 owner case under load | after | 6 changed files green, 164 passed; offers-signup alone green |
| `search.spec.ts` + `dashboard-rows.spec.ts` | 710e7010d | 45 passed |
| every browser project (chromium 629, rate-limit 3) after CI's 5 shell reds; the sidebar's Search stop pinned in shell, shell-cues, shell-geometry | 484f544a1 + pins | 632 passed, 7.9 min (CI step cap 10 min, within 20%) |
| rail Search button named "Search" (red on c6b790a9a; axe label-content-name-mismatch red on 9f94ab04b): shell, shell-cues, shell-geometry, search.spec | a6e2a8db3 + pin | 70 passed |

## search-timing size

Addendum 1 @ aaedb2cef: three small fixtures (own 300 of 3,300; 4,500 of 9,000; 20 of 40; foreign rows in three entities), the plan read
in the composer's own transaction with its settings. 14 s locally (was 79 s at 200,000 foreign). With enable_seqscan off the plan no
longer depends on the share, so CI statistics should not flip it (unmeasured until the first CI run).
