# POLY-108 — security conditions (seceng)

Written before the architect's ruling, against `feature/poly-108-custodial-accounts` at e7b2820f. Sources: SECURITY §4.2.1 (permission matrix), C-13, C-17, C-21, C-33, C-34, T-36, §4.5 (purge), R-1; ARCH §3.1 (`ledger_account`, `custodial_account` rows), §3.6 (sub-account naming, mapping, tax authorities), §6.1 (masking row); POLY-107 `arch-ruling.md` §1 and my `security-conditions.md` / `security-review.md` there; the merged `0033_ledger_tables.sql`, `0034_ledger_rules.sql`, `infra/backup/restore-lib.sh`; DESIGN §5.5 and `styled-screens/custodial-accounts.html`. Names, column types and migration layout are the architect's; this file states what must hold and the texts tests assert. Every refusal test asserts SQLSTATE **and** message; every guard has a positive case; every guard green on first run is shown red against its mutant. `provider_account`, provider links, sync, token refresh and unlink are POLY-64's and out of scope.

Fixed names below (constraint and trigger names) appear in asserted messages. The architect may rename one only by changing this file in the same commit as the ruling.

## S0. Every new object

| # | Condition | Test | Mutant it must catch |
|---|---|---|---|
| 0.1 | `custodial_account` is owned by `poly_owner`, ENABLE **and** FORCE RLS, `REVOKE ALL … FROM PUBLIC`. | C-13 catalog probe (`02_rls_catalog.sql`) covers it with no new exemption. | FORCE omitted. |
| 0.2 | Every new function: `SET search_path = ''`, qualified names, `REVOKE EXECUTE … FROM PUBLIC`. A new SECURITY DEFINER joins the definer allowlist (`tests/db/helpers/definers.ts`) and is pinned to the one table it is attached to (`pg_trigger.tgfoid` → `tgrelid`). | Catalog `proconfig`, `has_function_privilege('public', …)` false, the allowlist test. | Open search_path; a definer attached to a second table. |
| 0.3 | Every FK touching `custodial_account` is NO ACTION on delete and update (`confdeltype = 'a'`, `confupdtype = 'a'`). | Catalog pin, extending POLY-107's §0.6 set. | `ON DELETE CASCADE` from `custodial_account` to `ledger_account`, or `SET NULL`, which would detach posted sub-accounts silently. |
| 0.4 | `custodial_account` gets `app.refuse_truncate()` BEFORE TRUNCATE. | `refuse_truncate` count test (test 18) goes from 25 to **26**. | Trigger absent (count 25). |
| 0.5 | No login role other than `poly_app` (and `poly_purge`, S1.5) holds anything on `custodial_account`; `poly_worker` holds nothing (POLY-107 X6). | `11_poly_app_grants.sql` pins: `want_tbl` and `role_table_grants` gain `public.custodial_account` exactly as S1 states; `col_allow()` gains exactly the S1 INSERT and UPDATE columns. | An extra grant (e.g. table-level UPDATE). |

## S1. `custodial_account`: RLS, grants, delete

Matrix basis (SECURITY §4.2.1): reads are "Read dashboard, balances…" and "Read linked-account name and last-4" (viewer+). Creating or editing a custodial account and its sub-accounts is "Edit the chart of accounts" (manager+, **no step-up**). The screen's only drawn writes in scope are the Manual account tab of the New dialog and group-by (a read). Sync, Aggregator, Import file, Refresh token and Unlink are provider actions (step-up rows, POLY-64); DESIGN's screen comment already says viewers see none of them.

1. **SELECT** `TO poly_app USING (entity_id = any ((select app.visible_entities())))`, viewer+. Same predicate as `ledger_account_select` (0034:24).
2. **INSERT** `TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'))`. Column grant: the descriptive columns only, never `id`, `created_at`, or any server-stamped column.
3. **UPDATE** `TO poly_app USING (app.has_role(entity_id,'manager')) WITH CHECK (app.has_role(entity_id,'manager'))`. Column grant excludes `id`, `entity_id`, `created_at` (ARCH §3.1: tenancy columns not updatable). Which descriptive columns are updatable is the architect's.
4. **No DELETE for any login role.** Neither ARCH nor PRD nor DESIGN gives a delete or close path, so none is built. A later "close account" is a status column, not a DELETE.
5. **Purge exception, as `ledger_account` has it (0034:50, 59–60, 106–114):** `poly_purge` gets `SELECT, DELETE` under `TO poly_purge USING (true)`; the table gets the DELETE-only pair: statement-level BEFORE DELETE → `app.refuse_journal_statement()`, row-level BEFORE DELETE → `app.refuse_journal_row()` (the tombstone test), both reused, not copied, both **ENABLE ALWAYS**, plus the S0.4 truncate trigger ENABLE ALWAYS. No UPDATE refusal (poly_app may update). Purge order becomes lines, entries, ledger accounts, **custodial accounts**, counter (`ledger_account` references `custodial_account`).
6. **Creation runs as the user.** The create path (custodial row plus its ledger sub-accounts, S3) runs in one `withSession` transaction as `poly_app`, under the manager policies of both tables. No new definer for it. A definer here needs my written ruling first.
7. **Same-entity link.** `custodial_account UNIQUE (entity_id, id)`; `ledger_account` FK `ledger_account_custodial_fk (entity_id, custodial_account_id) → custodial_account (entity_id, id)`, `MATCH SIMPLE` (`custodial_account_id` nullable, `entity_id` NOT NULL), NO ACTION. Catalog pin `confmatchtype = 's'`.

Tests (each cell, both directions):

| Actor | SELECT | INSERT | UPDATE descriptive col | UPDATE `entity_id` | DELETE | TRUNCATE |
|---|---|---|---|---|---|---|
| non-member (`poly_app`) | 0 rows | T1 | 0 rows, row unchanged | T2 | T2 | T2 |
| viewer | sees row | T1 | 0 rows, row unchanged | T2 | T2 | T2 |
| manager | sees row | ok (positive) | ok (positive) | T2 | T2 | T2 |
| owner | sees row | ok | ok | T2 | T2 | T2 |
| `poly_owner` / superuser | — | — | — | — | T3 | T4 |
| superuser, `session_replication_role = replica` | — | — | — | — | T3 | T4 |
| `poly_purge`, live entity | — | — | — | — | T3 | — |
| `poly_purge`, tombstoned entity, its ledger accounts deleted first | — | — | — | — | deleted (positive) | — |
| `poly_worker` | T2 | T2 | T2 | T2 | T2 | T2 |

T1–T4 texts are in S6. A cross-entity link (manager of A inserts a `ledger_account` in A with B's custodial id, or a custodial id they cannot see) → S6 row 6, with a positive same-entity case.

## S2. The account-number mask (criterion 7; C-34, T-36, ARCH §6.1)

Rule: the full account number never enters the system. There is no field that accepts it, so there is nothing to truncate, redact or mask per role. Server-side truncation of a full number is **not** acceptable: it puts the full number through the request, the body parser, and any error path.

1. **Column.** `custodial_account.number_mask text NULL`, `CONSTRAINT custodial_account_number_mask_check CHECK (number_mask ~ '^[0-9A-Z]{4}$')` (alphabet: P2, decided B; the length of exactly 4 is not open). Null is allowed (manual accounts with no number, tax authorities). No other column on the table stores a number (no `account_number`, `full_number`, `provider_number`, or JSON column that could carry one).
2. **Input.** The create and update request schemas are `z.strictObject` and carry one field for it, `numberLast4`, `z.string().regex(/^[0-9A-Za-z]{4}$/)` then upper-cased, optional. A body with a longer value, or with any other field (e.g. `accountNumber`), is `400 {"code":"invalid"}` (`apps/web/src/lib/api/respond.ts`, existing). If a form exists (under O3 this loop has none; creation is command and API only), its field is labelled for the last 4 with `maxlength="4"`; there is never a full-number input on any page.
3. **Ledger names.** A derived sub-account name carries the mask only, written `··` + mask (ARCH §3.6, "Schwab brokerage ··4821"; DESIGN §5.7 uses the same form).
4. **Every read path returns the mask and nothing longer.** The response DTO is a `z.strictObject` with `numberLast4` (or the architect's name) and no other number field; the SvelteKit page load returns that DTO, not a row. Same for viewer, manager, owner (the matrix has nothing to vary).
5. **Logs, errors, audit.** No log line carries the mask or any request body field (C-33: opaque ids only; the existing route logs `entity_id` and an outcome). A refused body logs nothing of its content. The API never returns a Postgres `detail` (the pool's error callback already passes only type and SQLSTATE, `packages/db/src/pool.ts:11`; `apps/web/src/main.ts:22` likewise; both already refuse it). If an `audit_event` is written for a create or edit (not required by §4.2.1), its payload holds ids and at most the mask.
6. **Tests.** Canary `12345678901234` (low-entropy, digits only):
   - DB: direct INSERT as manager with `number_mask = '12345678901234'` → S6 row 1; also `'123'` and `'12345'` (the 4-bound both sides) → same; `'1234'` → ok; null → ok.
   - API: POST with `numberLast4: '12345678901234'` → 400 `{"code":"invalid"}`; POST with an extra `accountNumber` field → 400; `numberLast4: '1234'` → 201 and stored `1234`.
   - API: the canary POST leaves **no row** (a count before and after), so a build that truncates server-side fails.
   - Read: as a viewer, GET the custodial list and the page; the JSON keys of each item are exactly the DTO's; the mask field is `1234`; the canary string is absent from the response body.
   - Log: logger output captured across the refused canary POST contains neither the canary nor `1234`.

## S3. `ledger_account`: what POLY-107 left (arch-ruling §1 lines 14, 31)

**Additions.** `nature_class`, `custodial_account_id`, the default tax tag: nullable or defaulted, as ruled. `poly_app` INSERT grant widens by exactly those columns. The partial unique index is `ledger_account_custodial_nature_key ON (custodial_account_id, nature_class) WHERE custodial_account_id IS NOT NULL AND nature_class IS NOT NULL` (the `WHERE` clause is the architect's; the name is fixed).

**No widening (O1, concurred).** `poly_app`'s UPDATE grant on `ledger_account` stays exactly `(name, parent_id)`; `11_poly_app_grants.sql`'s UPDATE pin does not change. `class`, `normal_side`, `currency`, `number`, `nature_class`, `custodial_account_id` and the tax tag are set at INSERT and never updated by any login role. This is stronger than ARCH §3.1's "mutable until first posting" and removes both the freeze guard and its race (an FK check's `FOR KEY SHARE` does not conflict with a non-key UPDATE's `FOR NO KEY UPDATE`, so a "no lines yet" read can lose to a concurrent first posting). ARCH §3.1 is edited to "name and parent only, from creation". If the grant is ever widened, the freeze guard must then see every line whoever runs it (a definer owned by `poly_journal`, since `poly_owner` under FORCE RLS sees no line), must lock out a concurrent first posting, and must be ENABLE ALWAYS; that is a new ruling, not this one.

1. **Tests:** as a manager, UPDATE of each of `class`, `normal_side`, `currency`, `number`, `nature_class`, `custodial_account_id`, the tax tag → S6 row 3b, one row per column; UPDATE of `name` → ok (positive, posted account included).
2. **Parent lock (O2).** A BEFORE UPDATE row trigger `ledger_account_40_parent_lock` refuses a change of `parent_id` (`IS DISTINCT FROM`) on any account whose `nature_class` or `custodial_account_id` is not null. Text: S6 row 7. It reads only `OLD` and `NEW`, so it is SECURITY INVOKER and has no race. Positive cases: re-parent an account with both null → ok; rename a custodian sub-account (the mask-suffix rename, ARCH §3.6) → ok. Superuser in replica mode re-parenting a custodian sub-account → refused; mutant left `O` → commits.
3. **ENABLE ALWAYS.** ARCH §3.2 states every trigger on the four ledger tables is ENABLE ALWAYS; the parent lock is one.
4. **The drill grows. Plainly: this touches the drill.** `infra/backup/restore-lib.sh` `LEDGER_TRIGGERS` gains two entries, the parent lock and the seed trigger (S4.4), and the PASS text goes from `18 ledger triggers armed` to `20`. Rule: every trigger on a ledger table, and every ledger trigger on `entity`, is in L4. `custodial_account`'s three triggers are ENABLE ALWAYS but do **not** join L4: L4 checks the ledger's own guards, and a restored database missing a custodial DELETE guard still has the `ledger_account` FK in its way.
   **Drill texts, exact (the drill tests take these from here):**
   - `LEDGER_TRIGGERS` entries, as `table:name`, appended in this order: `ledger_account:ledger_account_40_parent_lock`, then `entity:entity_91_seed_chart`. In `pg_trigger`, each with `tgenabled = 'A'`: `tgrelid = 'public.ledger_account'::regclass` and `tgname = 'ledger_account_40_parent_lock'`; `tgrelid = 'public.entity'::regclass` and `tgname = 'entity_91_seed_chart'`.
   - DR9 PASS line (`restore-lib.sh:339`, unchanged except the count): `<inst>: <e> entities, <entries> entries, <lines> lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, 20 ledger triggers armed; newest entry <ts>` followed, on the base only, by ` (<m> min before <T>, <why>)`. For the fixture in `tests/infra/backup/ledger-check.test.ts:70` that is `base: 2 entities, 7 entries, 16 lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, 20 ledger triggers armed; newest entry …`, and `:76` matches `.*20 ledger triggers armed;`.
   - L4 fault parts, one row per trigger and mode:
     - parent lock left ordinary: `L4 a ledger trigger is missing or not ENABLE ALWAYS: ledger_account.ledger_account_40_parent_lock (mode O)`; dropped: the same ending `(mode absent)`; disabled: `(mode D)`.
     - seed trigger left ordinary: `L4 a ledger trigger is missing or not ENABLE ALWAYS: entity.entity_91_seed_chart (mode O)`; dropped: `(mode absent)`; disabled: `(mode D)`.
     - both at once: one part naming both, in list order: `L4 a ledger trigger is missing or not ENABLE ALWAYS: ledger_account.ledger_account_40_parent_lock (mode O), entity.entity_91_seed_chart (mode O)`.
   - The fixture's seeded source must be built by migrations that include the seed trigger, or its count of 20 is unreachable: a stand-in schema with 18 is a wrong build that the PASS row would catch only if its count is pinned at 20.
5. **Pre-existing rows.** The migration adds nullable columns only and rewrites no existing account.

## S4. The per-entity seeded chart

1. **When:** in the transaction that inserts the entity, for every entity, both insert paths: `poly_app`'s `entity_insert` (create entity) and `poly_govern`'s sign-up Person (`0014_sign_in_service.sql:136`). Not lazily on first use: a lazy seed by the user would need manager+ at a moment a later viewer-only path could reach first, and would make "the chart exists" a property of the app rather than the database.
2. **Form (ruled by the architect, accepted):** trigger `entity_91_seed_chart`, AFTER INSERT ON `public.entity` FOR EACH ROW, function `app.seed_chart()`. It must be **SECURITY DEFINER, owner `poly_journal`**, with `SET search_path = ''`, `REVOKE EXECUTE … FROM PUBLIC`, on the definer allowlist, attached only to `entity` (S0.2 pin). An invoker is not acceptable: it would run as the inserting role, and neither `poly_govern` (the sign-up Person path) nor a just-seated owner under `poly_app` (whose membership row may not yet exist when the trigger fires, so `has_role` would fail) can be relied on to pass `ledger_account_insert`. Granting either of them INSERT on `ledger_account` to make an invoker work is not acceptable.
   **Whose rows it may write:** only `public.ledger_account` rows with `entity_id = NEW.id`. Grants: `poly_journal` gets `INSERT` on `ledger_account` (the seed's columns only) under one policy `ledger_account_seed_insert FOR INSERT TO poly_journal WITH CHECK (true)`; no other role gains INSERT. The entity restriction is carried by the function, not the policy, so a catalog pin carries it too: `app.seed_chart` is the only function owned by `poly_journal` whose body names `ledger_account` in an INSERT (a `prosrc` scan over `pg_proc` where `proowner = 'poly_journal'::regrole`). No UPDATE, DELETE or SELECT on `ledger_account` for `poly_journal`: the function generates the parent ids itself (`gen_random_uuid()` into variables) and needs no `RETURNING`. If the build needs `RETURNING`, that is a SELECT grant and policy for `poly_journal` and comes back to me first.
   **Order on `entity`:** AFTER ROW triggers fire by name, so `entity_90_journal_counter` runs before `entity_91_seed_chart`. Neither depends on the other; the order is pinned only so the drill list and the catalog agree.
3. **What stops one entity's seed reaching another:** the function takes no argument and reads only `NEW.id`; a trigger function cannot be called directly; EXECUTE is revoked from PUBLIC; it is attached only to `entity`. Every seeded row's `entity_id = NEW.id` is also what the composite parent FK requires. Tests: create entity A as user 1 → A's chart exists, every row's `entity_id` is A, B's row count unchanged; sign-up as a new user → the Person has its chart (the `poly_govern` path); `SELECT app.seed_chart()` as `poly_app` → refused (qa pins the observed SQLSTATE; it is not a ruled text); `has_function_privilege('poly_app', 'app.seed_chart()', 'EXECUTE')` false; `poly_journal` holds no SELECT, UPDATE or DELETE on `ledger_account`.
4. **ENABLE ALWAYS, like `entity_90_journal_counter`**, because a counter with no chart, or a chart with no counter, is a half-made entity. It joins `LEDGER_TRIGGERS` (S3.4). Test: superuser in replica mode inserts an entity → the chart is seeded; mutant left `O` → no chart.
5. **Existing entities:** the migration backfills the chart for every entity with `purged_at IS NULL`, using a temporary policy dropped in the same file (0034's `entity_journal_backfill` pattern). A tombstoned entity gets nothing. A fresh-DB-only test passes without the backfill, so the test seeds an entity before the backfill runs, as POLY-107's counter test does.
6. **Seed conflicts fail loudly.** A backfill that meets an existing `(entity_id, number)` raises; it does not `ON CONFLICT DO NOTHING` past it, which would leave an entity without Suspense or Opening Balance Equity.

## S5. Tax authorities

A tax authority is a `custodial_account` like any other for RLS, grants and purge (S1). Differences:

1. `number_mask` is null unless the user enters one. A user may type the last 4 of an SSN or EIN here; that is still 4 characters under S2 and is acceptable.
2. It has no provider link in this loop because nothing has one. POLY-64 must refuse mapping a `provider_account` to a tax-authority custodial; that is POLY-64's condition, recorded here so it is not lost.
3. Its prepaid and refund accounts have null `nature_class`, so the partial index does not constrain them; their class, currency and nature are fixed at INSERT (S3) as for any account.
4. If tax authorities are seeded with the chart, they are seeded by the S4 definer under the same rules; if user-created, manager+ under S1.

## S6. Exact texts

| # | Where | SQLSTATE | Message (exact) |
|---|---|---|---|
| 1 | mask check | `23514` | `new row for relation "custodial_account" violates check constraint "custodial_account_number_mask_check"` |
| 2 | T1: INSERT by viewer or non-member | `42501` | `new row violates row-level security policy for table "custodial_account"` |
| 3 | T2: column or table without a grant (`entity_id` UPDATE, any `poly_app` DELETE, TRUNCATE by `poly_app`, anything by `poly_worker`) | `42501` | `permission denied for table custodial_account` |
| 4 | T3: DELETE by `poly_owner`, superuser (replica too), `poly_purge` on a live entity | `42501` | `journal rows are append-only` |
| 5 | T4: `TRUNCATE public.custodial_account` by `poly_owner`/superuser | `0A000` | `cannot truncate a table referenced in a foreign key constraint`; and `TRUNCATE public.custodial_account CASCADE` → `42501` `TRUNCATE on custodial_account is not permitted` |
| 6 | cross-entity custodial link | `23503` | `insert or update on table "ledger_account" violates foreign key constraint "ledger_account_custodial_fk"` |
| 3b | UPDATE of a `ledger_account` column outside `(name, parent_id)` by `poly_app` | `42501` | `permission denied for table ledger_account` |
| 7 | parent lock | `23514` | `ledger account <id> is a custodian sub-account; its parent cannot change` (`<id>` the account uuid) |
| 8 | second sub-account of one nature class for a custodial | `23505` | `duplicate key value violates unique constraint "ledger_account_custodial_nature_key"` |
| 9 | API body refused | HTTP 400 | body exactly `{"code":"invalid"}` |
| 10 | API create or edit by a viewer or a non-member (the database's row 2 `42501`, or 0 rows on UPDATE) | HTTP 404 | body exactly `{"code":"not_found"}`; never a 500, and no new error code (the existing `ERROR_CODES` has no `forbidden`, and both callers answer alike) |

UPDATE by a viewer or non-member is **not** an error (USING filters the row): assert 0 rows and the row unchanged.

Not specified on purpose: the direct-call error of the seed function (S4.3); the UI's wording for the refused form (ux-designer's); Postgres `detail` and `hint` (never asserted, never returned).

## S7. Assertions that a wrong build would still pass

1. "The full number is refused" tested only through the API: a DB with no check constraint passes. Test the DB directly (S2.6).
2. The canary POST asserted as 201 with `1234` stored: a server-side truncating build passes. It must be 400 with no row.
3. Mask tested with `'1234'` only: no negative, so a `text` column with no check passes.
4. Mask tested at length 5+ only: a `char_length <= 4` check passes; `'123'` must fail too.
5. A viewer-read test that looks for `•••1234` in the page: a DTO that also carries a full-number field passes. Assert the DTO's key set.
6. Frozen columns tested on `class` only: a grant that also lists `nature_class` or `custodial_account_id` passes. One refusal per column (S3.1), and the UPDATE grant pin exact.
7. Parent lock tested on a sub-account with `custodial_account_id` set only: a trigger that ignores `nature_class` (a nature-class account itself) passes. Test both columns, each alone.
8. Parent lock shown in normal mode only: a trigger left `O` passes. Replica-mode row with the `O` mutant.
9. Parent lock with no positive case: a trigger that refuses every UPDATE of a custodian sub-account (name too) passes, and breaks the mask-suffix rename. Rename it, and re-parent an ordinary account.
10. Drill: the L4 list grown but the PASS text still pinning 18, or the reverse; and no fault row for the parent lock at `O`.
11. Seed tested on a fresh entity only: a build with no backfill passes on a fresh DB (S4.5).
12. Seed tested by count only (`n` rows exist): a seed that inserts into the wrong entity, or the caller's current entity, passes. Assert every seeded row's `entity_id` and that a second entity's chart is untouched.
13. Seed tested via `poly_app` entity creation only: the sign-up Person path (`poly_govern`) without a chart passes.
14. Purge tested on a tombstoned entity only: a row trigger that always allows `poly_purge` passes. Live-entity `poly_purge` DELETE → S6 row 4.
15. Cross-entity link tested only with an id the manager cannot see: an RLS-only defence passes. Use a custodial id from another entity where the actor is manager of both, so only the composite FK refuses it.
16. Refusal asserted as "throws": every refusal asserts SQLSTATE and message (S6).
17. API write by a viewer asserted only as "not 2xx": a build that lets the raw `42501` reach `withHandle` and answer 500 passes. Assert 404 `{"code":"not_found"}` (S6 row 10).

## Answers to the inventory

inventory.md @ 3c701d3b, §4.

- **O1: accepted; S3 is written to it.** No UPDATE widening on `ledger_account`: `class`, `normal_side`, `currency`, `number`, `nature_class`, `custodial_account_id` and the tax tag are set at INSERT and never updated, so there is no freeze trigger and no race. What the earlier S3.3 to S3.6 become: S3.3 (the freeze must see every line) and S3.4 (the race) are gone, kept only as the conditions any future widening must meet (S3 opening paragraph). S3.5 (ENABLE ALWAYS) and S3.6 (the drill) now apply to the parent lock (S3.2 to S3.4 as numbered now), not to a freeze. **The drill list does not stay at 18:** the O2 parent lock is a trigger on a ledger table, ARCH §3.2 makes every such trigger ENABLE ALWAYS, and every ENABLE ALWAYS ledger trigger is in L4, so `LEDGER_TRIGGERS` gains `ledger_account:ledger_account_40_parent_lock`; with the seed trigger `entity:entity_91_seed_chart` (S4.2) the PASS text reads `20 ledger triggers armed` (exact texts in S3.4).
- **O2: ruled (S3.2).** `ledger_account_40_parent_lock`, BEFORE UPDATE, row-level, SECURITY INVOKER, ENABLE ALWAYS. It refuses a `parent_id` change on an account whose `nature_class` or `custodial_account_id` is not null: SQLSTATE `23514`, message `ledger account <id> is a custodian sub-account; its parent cannot change`, where `<id>` is the account's uuid (S6 row 7). Whether a sub-account's parent is right at INSERT is the architect's.
- **O9: mine stands.** Refuse, never truncate. The database CHECK is `^[0-9A-Z]{4}$`, upper case only, not the inventory's `^[0-9A-Za-z]{4}$`: one stored form, so the derived "··4821" names and any later match against a provider's last 4 compare equal. The API accepts `^[0-9A-Za-z]{4}$` and upper-cases before the insert (S2.2). P2 is decided B (Principal, origin 4e949472), so letters are admitted as S2 says.
- **O10: concurred; the architect edits the file.** `custodial_account` joins `read-books` (viewer+ read) and `chart-rules-edit` (manager+ write, no step-up) in `packages/tenancy/permission-matrix.json`. The architect makes the edit under POLY-108b, since D6 is theirs, and the lead adds the path to 108b's `paths` (it is in no sub-issue's paths today). Both rows stay inactive, so qa's own tests cover S1's table, not the matrix runner. No `audit_event` for create or edit: the audited action is the provider mapping change (§4.2.1), which is POLY-64's.

## For the Principal

**P1. Account numbers typed into name fields: decided A (Principal, issue comment @ 08bedb5e).** The custodial account's name and institution stay free text with no digit-run rule. No condition or test in S0 to S7 depends on P1; none is removed or added. qa writes no test that refuses a digit run in a name.

This is an accepted risk and belongs in SECURITY §11 Open Risks (Accepted), next free number, approver the Principal. Draft for the Principal to see, then for the SECURITY edit after green:

> **R-NN Full account numbers in free-text names.** The account-number field on a custodial account takes the last 4 characters only (C-34), but the account's name and institution are free text. A user who types a full account number there (for example "Checking 12345678") stores it, and every member of the entity, viewers included, then sees it on Custodial Accounts and in the derived ledger names. No rule refuses it, by the Principal's decision of 2026-12-04, taken against seceng's recommendation to refuse runs of 7 or more digits in those two fields. Exposure stays inside the entity's members (RLS, §4.2.1); it does not reach logs (C-33), and an export or a backup carries it like any other name. Ledger account names and memos are free text on the same terms. Rich Mosko (2026-12-04)

**P2. Which characters a mask may hold: decided B (Principal, origin 4e949472).** Digits and capital letters, exactly 4. S2 stands as written.

