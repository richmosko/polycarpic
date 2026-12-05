# POLY-108 — security review (seceng)

## Ruling review

Reviewed: `arch-ruling.md` @ f8291705 (origin tip 6199b9b7), against `security-conditions.md` @ cfcde5f1 plus its P1/P2 records. Nothing was run; claims about Postgres behaviour not shown in the tree are marked (unrun).

**Verdict: two must-fix items (M1, M2), both wording in the ruling, neither changes a test's expected result. qa may start now. The builders do not start until an addendum answers M1 and M2.**

### Conditions S0 to S7

| Condition | Result | Where in the ruling |
|---|---|---|
| S0.1 owner, ENABLE + FORCE RLS, no PUBLIC | met | §1 preamble, §1.1 |
| S0.2 search_path, revoke, definer allowlist, pinned to one table | met for `app.seed_chart()` and `app.refuse_custodial_reparent()` (§1.2, §1.3). The S4.2 `prosrc` pin (the only `poly_journal` function that inserts into `ledger_account`) is not restated; it stands from S4.2 and qa writes it | §1.3 |
| S0.3 FKs NO ACTION | met | §1.1, §1.2 |
| S0.4 truncate trigger, count 25 → 26 | met | §1.1, §9.2 |
| S0.5 grants pinned, nothing for `poly_worker` | met | §1.1, §9.2 |
| S1.1–S1.3 policies | met. UPDATE grant is `(name)` only, stricter than S1.3 allows | §1.1 |
| S1.4 no DELETE | met | §1.1, §4 (no PATCH or DELETE route) |
| S1.5 purge pair, ENABLE ALWAYS, purge order | met | §1.1, §8 §3.2 |
| S1.6 create runs as `poly_app`, no new definer | met | §3 `createCustodialAccount(tx, …)` |
| S1.7 composite FK, MATCH SIMPLE | met | §1.2 |
| S2.1 mask column and check | met, text unchanged | §1.1 |
| S2.2 input refused, never truncated; upper-cased | met | §4 |
| S2.3 derived names carry `··<mask>` only | met | §2 Naming |
| S2.4 DTO strict, page returns the DTO | met (`custodialAccount` strictObject; GET and load share it) | §4, §5 |
| S2.5 no body content in logs, no `detail` | met | §4 |
| S3 no widening; UPDATE stays `(name, parent_id)` | met | §1.2 |
| S3.2 parent lock: invoker, OLD/NEW only, ENABLE ALWAYS, text | met | §1.2 |
| S3.4 drill texts | met, by reference to S3.4 unchanged | §7 |
| S4.1 both entity-insert paths | met (trigger on `entity`) | §1.3 |
| S4.2 definer owned by `poly_journal`, INSERT only, no SELECT/UPDATE/DELETE, no `RETURNING`; `custodial_account_id` left out of the grant | met | §1.3 |
| S4.3 no argument, `NEW.id` only | met | §1.3 |
| S4.4 ENABLE ALWAYS, in L4 | met | §1.3, §7 |
| S4.5 backfill of live entities, temporary policy dropped | met for the INSERT; **the pre-check's read is unspecified: M1** | §1.3 |
| S4.6 conflicts fail loudly | met (pre-check `P0001`, no `ON CONFLICT`) | §1.3 |
| S5 tax authorities | met (a type, no provider column, excluded from the summary). The POLY-64 condition (no mapping to a tax authority) stays in S5.2 | §1.1, §3 |
| S6 texts | met, used unchanged; S6 row 10 covered by `LedgerRefused` → 404 | §3, §4 |
| S7 | stands, and §9.1 adds to it | §9.1 |

### §2 Concurrency: the parent-row `SELECT … FOR UPDATE`

Accepted.
- Privilege: `FOR UPDATE` needs UPDATE on at least one column, which `poly_app` holds `(name, parent_id)` (0034:20) (unrun).
- RLS: a locking SELECT also applies the UPDATE policy's USING, so a manager locks and a viewer or non-member locks nothing; no error is raised (unrun).
- Triggers: a row lock fires no UPDATE trigger, so the parent lock and the DELETE-only refusals do not fire.
- Isolation: `withSession` sets none, so READ COMMITTED; after the wait, the sibling read takes a new snapshot and sees the first create. The test (§9.1 item 12) relies on this; under REPEATABLE READ it would not hold.
- Lock order by number prevents a create/create deadlock.

The viewer case is M2.

### §1.3 Backfill pre-check and its `P0001` text

The text is accepted as written, `<n>` the count, SQLSTATE `P0001`. Tests assert it exactly (§9.1 item 17a).

### §4 The create route's answers

Accepted: 201 `{"id"}`, 400 `{"code":"invalid"}`, 404 `{"code":"not_found"}` for a non-uuid `[id]` and any `LedgerRefused`, 401 `unauthenticated`, anything else thrown. GET by a non-member answers `[]`, the same as an empty entity, so membership does not leak. `name` and `institution` stay free text under P1 A.

### §6 U5's lint scope

Accepted. The tables are `journal_entry`, `journal_line` and `entity_journal_counter`; the allow list is `packages/ledger/src/` and the schema file; tests and migrations are out of scope. `ledger_account` and `custodial_account` are not in it, rightly: writes to them outside `packages/ledger` are still under RLS and the database's checks; U5 was about the order of journal writes. Advisory A3 applies.

### Must-fix

- **M1. Name the role and the temporary read for the backfill pre-check.** The pre-check counts live entities holding an account with a seed number, so it reads `ledger_account`. As ruled, the backfill runs as `poly_journal`, which holds no SELECT on `ledger_account`, so the count fails with `42501`. Run as `poly_owner` instead, FORCE RLS gives no policy, so the count is always 0, and the clash surfaces as a `23505` from the INSERT instead of the ruled `P0001`. Either way §9.1 item 17a would go red against a correct-looking build. The fix:
  - in 0036, for the backfill only, `GRANT SELECT (entity_id, number) ON public.ledger_account TO poly_journal` and a policy `ledger_account_seed_backfill FOR SELECT TO poly_journal USING (true)`;
  - both are dropped and revoked in the same file, before it ends, like `entity_seed_backfill`.
  - Pin after 0036: `poly_journal` holds no SELECT on `ledger_account`, and no policy named `%_backfill` exists on `ledger_account` or `entity`.
- **M2. Fix the order inside `createCustodialAccount`.** The `custodial_account` INSERT is the first statement, so a viewer or non-member is refused with `42501` → `LedgerRefused` → 404 before any lock or parent read. Then come the parent lock, the sibling read, the sub-account inserts and the renames. If the parent lock came first, a viewer's lock would return zero rows (no error), and code that treats a missing parent as unexpected would throw a 500 instead of S6 row 10's 404. A parent missing for any other reason is also `LedgerRefused` `not_found`, never a 500. Test: S7 item 17 and §9.1 item 16 already pin the 404. Add a viewer of the *same* entity, not only a viewer of another one.

### Advisory (not blocking)

- **A1.** `subAccountFor` takes the same parent lock before it numbers a new child. Without it, two first postings needing the same new nature account collide on `UNIQUE (entity_id, number)`, a `23505` and a 500. That is a failure of availability only, not a security gap.
- **A2.** qa writes S4.2's `prosrc` pin (above, S0.2 row) and the M1 pin.
- **A3.** U5 scans every source extension the tree uses under `apps/` and `packages/` (`.ts`, `.js`, `.mjs`, `.cjs`, `.svelte`). A rule that reads only `.ts` misses a `.svelte` server block. Add one `.svelte` negative case.
- **A4. Mine, after green.** SECURITY:
  - R-NN (P1 A, the draft in `security-conditions.md`);
  - `custodial_account` in §4.2.1's read and chart-edit rows;
  - C-34's "Tested by" naming the mask check and the API refusal test;
  - the purge order in §4.5.

### §9.2 Existing tests the build changes

Each change is allowed only by the exact amount stated. Any other change to these files, or to any other existing test, comes to me first.

| Line | Ruling | Exact allowed move |
|---|---|---|
| `tests/db/ledger-append-only.test.ts:193, 200, 259`, `rows(B)` `[2, 1, 1, 2]` | **yes** | the `ledger_account` element only, `2 → 17` (+15, the seed). The other three elements do not move |
| `tests/db/pgtap/04_tenancy.sql:68` refuse_truncate count | **yes** | `25 → 26`, and only by `custodial_account_91_no_truncate` |
| `tests/db/pgtap/11_poly_app_grants.sql` | **yes** | `ledger_account` INSERT gains exactly `nature_class`, `custodial_account_id`, `tax_tag` (7 → 10); its UPDATE stays `name`, `parent_id`. `custodial_account` joins `want_tbl` as `SELECT` and the `role_table_grants` list. Nothing for `poly_worker`. (The `col_allow()` change is in `02_rls_catalog.sql`: see Build run 1, row 1.) |
| definer allowlist (`packages/db/sql/definers.json`, `tests/db/helpers/definers.ts`) | **yes** | exactly one entry, `app.seed_chart()`, owner `poly_journal`, attached to `entity`. `app.refuse_custodial_reparent()` is invoker and is not on it |
| tests pinning `poly_journal`'s grants (the files listed in §9.2) | **yes, where they pin it** | exactly `INSERT (id, entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag)` on `ledger_account` and the policy `ledger_account_seed_insert`. No SELECT, UPDATE or DELETE, and no temporary backfill grant left behind (M1). qa's red run lists which files moved |
| `tests/infra/backup/ledger-check.test.ts:70, 76` | **yes** | `18 → 20`, with the two list entries and fault texts of S3.4 |
| `apps/web/src/lib/api/openapi-contract.test.ts:30-47, 55` ("are exactly these sixteen") | **yes** | `WANT` gains exactly `GET /api/v1/entities/{id}/custodial-accounts` and `POST /api/v1/entities/{id}/custodial-accounts`, in sorted order, and the title's `sixteen` becomes `eighteen`. The comment above `WANT` may name POLY-108 for the two. Nothing removed or reordered otherwise; the `[red if: …]` clause unchanged |
| any test counting a new entity's `ledger_account` rows (not listed in §9.2) | **yes, if found** | `+15` per entity created after 0036, nothing else. The C-13 probe gains no exemption; `tests/db/matrix.test.ts` moves only by `public.custodial_account` joining `read-books` and `chart-rules-edit` |

**qa may start.**


### The two new routes: what must be pinned

The gate in `apps/web/src/hooks.server.ts` covers both routes by prefix (`isApi`, :66). That gate requires a live session, a same-origin JSON request for a POST (:74, `cross_origin`), and refuses with `second_step_required` (:145). Nothing new is built for them; these pins show the routes stay inside it:

1. **Not public.** Neither path joins `PUBLIC_ROUTES` or `OPTIONAL_SESSION_ROUTES` (`apps/web/src/lib/public-routes`), and neither registry entry sets `public: true`. The existing exact-set test of those sets must not move. If it moves, it comes to me.
2. **The gate fires on the new path.** In the API tests, against `POST /api/v1/entities/{id}/custodial-accounts`:
   - no session → `401 {"code":"unauthenticated"}`;
   - a foreign or missing `Origin` → `403 {"code":"cross_origin"}`;
   - a session whose second step is required → `403 {"code":"second_step_required"}`.

   Each case leaves no row. Against `GET`: no session → 401.
3. **Published contract.**
   - The registry entries publish `401: unauthenticated` and `403: gated` on both routes, `400` and `404` on POST, and `404` on GET.
   - In `openapi.json` the POST request body carries `"additionalProperties":false`, its properties are exactly `name`, `institution`, `accountType`, `numberLast4`, and `numberLast4`'s `pattern` is `^[0-9A-Za-z]{4}$`.
   - The 200 item schema's properties are exactly the §5 `custodialAccount` keys, so no number field other than `numberLast4`.
   - These go beside the existing "request bodies are strict" cases in this file.
4. **GET with a non-uuid `[id]`** → `404 {"code":"not_found"}`, as POST does (§4 did not state it for GET; this is that text).
5. **Not required:**
   - step-up, because §4.2.1 chart edit has none (S1);
   - a rate limit. A manager can create custodials only in entities they manage, each create is a few rows, and the existing limits are on mail and sign-in paths. If abuse shows, it is a later issue, not a gap in this loop.


## Build run 1

Read from backend-108's log of all `tests/db` on its local build 76f6aa48 (`/Users/mosko/Projects/polycarpic/.claude/worktrees/backend-108/temp/db-all.log`): 13 of 90 files and 28 tests red. Every failure is classed below.

### Must rule: the R11 mutant now green on the fault

`tests/db/ledger-migration.test.ts:84-89`, "REVOKE of the entity grant removed". The mutant cuts 0034's `REVOKE … public.entity … poly_journal`, then checks the end state after every migration. 0036 grants poly_journal the same entity read for its backfill and revokes it, so the end state is clean and the guard test passes on the fault. **Not accepted as is.** The form:

- **R11 reads 0034 alone.** The R11 block (the end-state test at :74 and both mutants at :84 and :91) runs the migrations through 0034 and stops there, as its title says ("the cleanup is cut from 0034"). The mutant is then red on the fault again. The DROP POLICY mutant stays red either way (0036's policy is `entity_seed_backfill`, a different name), but it moves with the block so that both mutants test the same thing.
- **0036 gets the same pair of its own,** checked after 0036 with 0034 intact. `violations()` gains the M1 pins: poly_journal holds no SELECT on `ledger_account` (table or any column), and no policy named `%_backfill` exists on `entity` or `ledger_account`. Four mutants, each cut from 0036 only, each red:
  - the REVOKE of the entity read;
  - the REVOKE of the `ledger_account` read;
  - the DROP of `entity_seed_backfill`;
  - the DROP of `ledger_account_seed_backfill`.

  A fifth case: 0036's end state is clean on the real files.
- **0036 does not change** for this: re-granting and revoking within the file is the ruled form (Addendum 1 M1).
- One mutant that cuts the REVOKE from both files is not enough. It shows that "some revoke" happens, not that each file cleans up after itself.

### Existing tests beyond §9.2

| Test | Red because | Ruling | Exact allowed move |
|---|---|---|---|
| `pgtap/02_rls_catalog.sql` test 21 (C-13 real chain: `ledger_account`, `custodial_account` `column_grant_not_allowlisted`) and test 102 (canaries dropped) | `col_allow()` (:26-40) does not name the new poly_app column grants | **yes** | `col_allow()` gains exactly 9 entries: `insert:public.ledger_account.nature_class`, `…custodial_account_id`, `…tax_tag`; `insert:public.custodial_account.entity_id`, `…name`, `…institution`, `…account_type`, `…number_mask`; `update:public.custodial_account.name`. No exemption, no reason entry. Test 102 then passes unedited |
| `pgtap/11_poly_app_grants.sql` tests 2, 4, 12, 13 | the want lists lack `custodial_account` | **yes** | `custodial_account` is pinned exactly as `ledger_account` already is: in test 2's table list as `SELECT`; in test 4 the same per-column entries `ledger_account` has, for SELECT on every column, INSERT on the 5, UPDATE on `name`; in test 12's array and test 13's `NOT IN` list, `public.custodial_account`. `ledger_account` gains only its 3 INSERT columns. Titles may name the new table; nothing removed |
| `pgtap/11_poly_app_grants.sql` tests 17, 18 (canaries) | test 2's want list, as above | **no edit** | they pass once tests 2 and 4 are updated; the canary SQL and its expected `qa_canary_149` stay as they are |
| `sign-in-controls-pins.test.ts:18` "control: no plant, no failure" | 11 is red unplanted | **no edit** | it passes once 11 is updated |
| `ledger-numbering.test.ts:240-249` "each poly_journal trigger function is attached only to its intended table" | `seed_chart` is not in `allowed`, so it falls into the default `['journal_line']` | **yes** | `allowed` gains exactly `seed_chart: ['entity']`. The fallback and `toBeGreaterThanOrEqual(5)` stay. `refuse_custodial_reparent` is invoker, owned by poly_owner, so it is not in this map |
| `matrix.test.ts:46` and `:78` (reverse coverage, canary) and `ledger-matrix.test.ts:34` | `public.custodial_account` is in no matrix row | **no edit** | they pass when the architect adds `custodial_account` to `read-books` and `chart-rules-edit` in `permission-matrix.json` (O10, POLY-108b). No exemption or unlisted entry for it |
| `pgtap/04_tenancy.sql` test 18 and `ledger-append-only.test.ts:192, 193, 200, 259` | as §9.2 | **yes**, as §9.2 | `25 → 26`; the fourth element `2 → 17` only. Line 192, `rows(A)`, moves the same way, since entity A is seeded as B is |

### qa's moves in red-run.md @ d665f76c (diff c5f92dd4..d665f76c)

1. **`ledger-append-only.test.ts:192`, `rows(A)` `[2, 1, 1, 2]` → `[2, 1, 1, 17]`: yes.** Entity A is created through the seeded path, as B is; only the fourth element moves, by 15. **One line is missing.** Line 193, `rows(B)`, in the same test is still `[2, 1, 1, 2]`, while lines 200 and 259 assert B at 17. With the seed, 193 is red once 192 passes. It must also become `[2, 1, 1, 17]`, and nothing else in the test moves. The §9.2 row named 193, 200, 259, and the edit made 192, 200, 259: the move allowed is all four lines.
2. **`11_poly_app_grants.sql`, the `role_column_grants` `NOT IN` list gains `public.custodial_account`: yes.** That list is the set of tables holding a table-level grant, whose columns test 13 leaves to the exact column check (`want_col`, test 4). It must stay identical to test 12's array, apart from that array's two non-tenant entries, and after the edit it is. `custodial_account`'s columns are not unchecked. `want_col` pins its 5 INSERT and 1 UPDATE columns exactly, and test 2 pins its table SELECT. A table added to `NOT IN` without a matching test 12 entry and `want_col` rows would be an unpinned table; that is not the case here. The rest of qa's 11 diff also matches the ruling: `want_tbl` +1, `want_col` +9, test 12 +1. `want_col` carries no per-column SELECT rows, as for `ledger_account`; this supersedes the "SELECT on every column" wording in the 11 row above.

### Red for reasons outside the rulings (no ruling needed; for the lead to route)

- **`web-server*.test.ts`, `web-server-start.test.ts` (10), `ops-hardening.test.ts` S-7(b).** `apps/web/build/handler.js is missing`. The worktree has no web build. These are not build results. They are rerun after `pnpm --filter @poly/web build`. The S-7(b) crash case most likely shares the cause (unverified until the rerun).
- **`custodial-seed.test.ts`.** These are qa's new tests, not existing ones, and the build looks right:
  - **The `search_path` row is a harness misread.** The array's text form of the element `search_path=""` is `{"search_path=\"\""}`, which is what the log shows. The pin in `ledger-numbering.test.ts:230` reads the same catalog with `proconfig @> ARRAY['search_path=""']` and passed for `seed_chart`. qa uses that form.
  - **The `null` vs `""` rows** are psql's `-tA` printing NULL as empty. qa reads with a NULL marker (`\pset null`) or `coalesce`.
- **`custodial-tables.test.ts` purge case.** The fixture's superuser `INSERT INTO public.entity` meets `app.seat_creator()`'s `42501 no user in context`. That is a fixture defect: entity fixtures go through the helper the ledger tests use. Note that the scratch entities must exist before the assertion, as `ledger-append-only` builds them.

**Addendum 1 @ 771690f9: M1 and M2 met, A1 and A3 adopted. Builders may start.**

## Build review @ c872fa15

Read: the diff `main...c872fa15`: 0035, 0036, `packages/ledger/src/custodial.ts`, the route, the page load, `view.ts`, the schemas, `definers.json`, `permission-matrix.json`, `restore-lib.sh`, `layers.json`, and every moved test file. qa's run records are `red-run.md` Build runs 2 and 3: 161 of 161 custodial db tests pass, and the moved existing tests pass. I started no container suite; results are qa's, read against the test source.

**Verdict: met. No must-fix.** The conditions, M1, M2, A1 and A3 are met. Every existing test moved by the amount allowed and no more. The SECURITY edits below land after the Principal sees R-41.

### Conditions

| Condition | Result | Evidence |
|---|---|---|
| S0.1 owner, ENABLE + FORCE, no PUBLIC | met | 0035 ENABLE; 0036 FORCE and `REVOKE ALL … FROM PUBLIC`; C-13 (pgtap 02) green with no exemption |
| S0.2 functions | met | `seed_chart`: definer, poly_journal, `search_path = ''`, PUBLIC revoked, in `definers.json`, attached to `entity` only (`custodial-seed`, `ledger-numbering`). `refuse_custodial_reparent`: invoker, `search_path = ''`, PUBLIC revoked. The S4.2 `prosrc` pin exists (`custodial-seed.test.ts:98`) |
| S0.3 FKs NO ACTION | met | 0035; `custodial-tables.test.ts:51` pins `a`, `a`, `s` |
| S0.4 truncate trigger, 26 | met | 0036; pgtap 04 |
| S0.5 grants | met | 0036; pgtap 11 |
| S1.1–S1.4 policies, no DELETE | met | 0036 (1); UPDATE `(name)` only |
| S1.5 purge pair, ENABLE ALWAYS | met | 0036, reusing 0034's functions; replica DELETE refused (`custodial-tables.test.ts:146`) |
| S1.6 create as poly_app, no definer | met | `custodial.ts` runs on the caller's `tx`; no new definer besides the seed |
| S1.7 composite FK | met | `ledger_account_custodial_fk`, MATCH SIMPLE; cross-entity test with the FK text (`custodial-ledger.test.ts:114`) |
| S2.1 mask check | met | 0035 `^[0-9A-Z]{4}$`; DB refuses the canary, `123`, `12345`, `abcd`, `12-4`, `''` (`custodial-tables.test.ts:83`) |
| S2.2 refuse, never truncate | met | `createCustodialBody` strict; the route upper-cases; canary → 400, no row (`custodial-api.test.ts:60`) |
| S2.3 derived names `··<mask>` only | met | `withMask` in `custodial.ts` |
| S2.4 DTO strict on every read path | met | GET parses each item through `custodialAccount`; the page goes through `view.ts` `accountOf` (no `createdAt`); key sets pinned (`custodial-api.test.ts:145, 234, 256`; contract test :56) |
| S2.5 logs | met | only `custodial.created {outcome, entity_id}`; a refusal logs nothing; capture judged below |
| S3 no widening; parent lock | met | UPDATE grant unchanged; `ledger_account_40_parent_lock` invoker, ENABLE ALWAYS, S6 row 7 text; replica row (`custodial-ledger.test.ts:102-108`) |
| S3.4 drill | met | `LEDGER_TRIGGERS` +2 in order; PASS `20 ledger triggers armed`; seven L4 fault rows, each first proving the fault fired in the copy |
| S4.1–S4.4 seed | met | trigger on `entity` covers both paths (sign-up Person case in `custodial-seed`); poly_journal INSERT only, `custodial_account_id` absent from its grant, no SELECT and no `RETURNING`; ENABLE ALWAYS with a replica row |
| S4.5, S4.6 backfill | met | live entities only, no `ON CONFLICT`, P0001 pre-check (n = 1 and 2, tombstoned clash, `1000`), backfill equal to the trigger's chart |
| M1 | met | temporary column-exact reads and two policies, dropped and revoked; `ledger-migration` checks 0036's own cleanup (four mutants plus the clean case) and R11 through 0034 alone, as ruled in Build run 1 |
| M2 | met | `createCustodialAccount`: INSERT first, then locks, siblings, sub-accounts, renames; a missing parent is `LedgerRefused`. Viewer of the same entity → 404, count unchanged (`custodial-api.test.ts:100`; service :128) |
| A1 | met | `subAccountFor` re-reads after the lock; two-connection test (`custodial-service.test.ts:201`) |
| A3 | met | `scripts/layers/plugin.mjs`; `tests/layers/journal-sql.test.ts` |
| S5 tax authority | met | `tax_authority` makes no sub-accounts and is excluded from the summary |
| S6 texts | met | asserted verbatim in the files above |
| New routes (pins section) | met | not public (`custodial-contract.test.ts:34`); 401, `cross_origin`, `second_step_required` on POST (`custodial-api.test.ts:181-192`); published body and item keys exact; GET with a non-uuid id → 404 |
| O10 matrix | met | `custodial_account` in `read-books` and `chart-rules-edit`; `matrix` and `ledger-matrix` green unedited |

### Existing tests that moved, against the allowed amount

| File | Allowed | Moved | Result |
|---|---|---|---|
| `ledger-append-only.test.ts:192, 193, 200, 259` | fourth element `2 → 17`, all four lines | exactly that | ok |
| `pgtap/04_tenancy.sql` test 18 | `25 → 26` | `26`, title names `custodial_account` | ok |
| `pgtap/02_rls_catalog.sql` `col_allow()` | +9, no exemption | the 9 named, no exemption | ok |
| `pgtap/11_poly_app_grants.sql` | `want_tbl` +1, `want_col` +9, test 12 +1, test 13 `NOT IN` +1 | exactly that | ok |
| `ledger-numbering.test.ts` | `seed_chart: ['entity']` | exactly that | ok |
| `ledger-migration.test.ts` | R11 through 0034; 0036's own four mutants plus the clean case; M1 pins in `violations()` | exactly that; the 0034 mutants are unchanged except `through: '0034'` | ok |
| `ledger-check.test.ts:70, 76` and the new L4 rows | `18 → 20`, S3.4 texts | exactly that | ok |
| `tests/infra/backup/drill.test.ts` | not named in my tables; the same PASS text as `ledger-check` | `18 → 20` in `COUNTS`, nothing else | **yes**, the same move |
| `openapi-contract.test.ts` | +2 routes, `sixteen → eighteen` | exactly that | ok |
| `tests/ci/db-areas.test.ts` | the six new custodial files join `tenancy` (ruling §7) | exactly that | ok |
| `packages/ledger/src/index.test.ts` | F4, ruled by the architect | the stub replaced by the export list | ok, not a security pin |
| `sign-in-controls-pins`, `matrix`, `ledger-matrix`, the 11 canaries | no edit | unedited, green | ok |

### qa's log-capture fix (red-run.md Build run 2)

**Accepted; the check is no longer vacuous.** Before, `vi.mock('@poly/config/log')` did not intercept the route's logger, so "no canary in the logs" passed on an empty capture. Now:
- `custodial-api.test.ts:9-11` mocks the module by file path and wraps `createLogger` with a stream sink, which is the pattern `auth-service-main` uses.
- The canary case first makes a good create and asserts the capture holds a line (:64), so a broken capture fails the test instead of passing it.
- The not-contain checks run on the capture with uuids stripped (:71-73), so a uuid containing `1234` cannot hide or fake a match.
- The refusal case asserts no `custodial.*` event at all (:215).

What it does not prove: a log written by another service. None is in this path.

### SECURITY edits (draft; mine to land after the Principal sees R-41)

Version 1.36.0 → 1.37.0. No history text.

1. **§11 Open Risks (Accepted), new row R-41**, the text the Principal was shown (corrected @ 09690e5b), unchanged:
   > **R-41 Full account numbers in free-text names.** The account-number field on a custodial account takes the last 4 characters only (C-34), but the account's name and institution are free text. A user who types a full account number there (for example "Checking 12345678") stores it, and every member of the entity, viewers included, then sees it on Custodial Accounts and in the derived ledger names. No rule refuses it, by the Principal's decision of 2026-12-04, taken against seceng's recommendation to refuse runs of 7 or more digits in those two fields. Exposure stays inside the entity's members (RLS, §4.2.1); it does not reach logs (C-33), and an export or a backup carries it like any other name. Ledger account names and memos are free text on the same terms. Rich Mosko (2026-12-04)
2. **C-34**, Lives at / Tested by:
   - Lives at: each `packages/import-*`; `custodial_account_number_mask_check` (exactly 4 of `[0-9A-Z]`) and the create schema in `apps/web/src/lib/api/schemas.ts`.
   - Tested by: per-adapter fixture containing canary numbers; pgTAP: a viewer cannot read the payload; `tests/db/custodial-tables.test.ts` (the database refuses a full number and every length but 4); `tests/db/custodial-api.test.ts` (a full number is 400, leaves no row and reaches no log line; every read path returns the mask only).
   - Body: add "A custodial account stores the last 4 characters of its number and never the full number; a full number is refused, never truncated."
3. **§4.2.1**:
   - "Read dashboard, balances…": the enforced-by cell names `custodial_account` beside the existing SELECT policy.
   - "Edit the chart of accounts…": add "Creating a custodial account and its ledger sub-accounts is this action (manager+, no step-up); it runs as the user under the manager policies of `custodial_account` and `ledger_account`, with no definer."
   - "Read linked-account name and last-4": unchanged.
4. **§4.5 purge order** (line 754): "`journal_line`, `journal_entry`, `ledger_account`, `custodial_account` and `entity_journal_counter` included".
5. **§5 data classification, T3 row**: unchanged. "Account last-4" is already listed. R-41 records the residual.
6. **C-21** (it names the guarded tables): beside `ledger_account`'s DELETE-only pair, add `custodial_account` with the same pair and TRUNCATE refusal, ENABLE ALWAYS. Add the parent lock (`ledger_account_40_parent_lock`, ENABLE ALWAYS, 23514) and that `ledger_account`'s class, normal side, currency, number, nature class, custodial link and tax tag are set at INSERT only (no login role's UPDATE grant names them).

**qa's passkey fixture change, 6a8ea5c8: yes, accepted. Neither spec proves less.** The new `pkaddr` is seeded exactly as `pkint` is (internal transport, counter 0, the same loop), so client-address F7 still signs in with a fresh internal passkey. sign-in-passkey's internal case keeps `pkint` with its counter at 0. Neither spec asserted the counter regression; it was an ordering accident between the two specs. The refusal of a lower counter keeps its own test, `tests/db/step-up-reauth.test.ts:431` ("a counter LOWER than the stored one is refused; the stored counter does not go down").
