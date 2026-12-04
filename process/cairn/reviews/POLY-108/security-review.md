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
| `tests/db/pgtap/11_poly_app_grants.sql` | **yes** | `ledger_account` INSERT gains exactly `nature_class`, `custodial_account_id`, `tax_tag` (7 → 10); its UPDATE stays `name`, `parent_id`. `custodial_account` joins `want_tbl` as `SELECT` and the `role_table_grants` list. `col_allow()` gains exactly 9: those 3, plus 5 `insert:public.custodial_account.*` (`entity_id`, `name`, `institution`, `account_type`, `number_mask`) and 1 `update:public.custodial_account.name`. Nothing for `poly_worker` |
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

**Addendum 1 @ 771690f9: M1 and M2 met, A1 and A3 adopted. Builders may start.**
