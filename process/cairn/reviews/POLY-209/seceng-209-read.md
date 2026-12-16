# seceng read of POLY-209's ruling (§1.4, §1.5, the copy path, S14)

Read against `origin/feature/poly-209-chart-templates:process/cairn/reviews/POLY-209/ruling.md` @ a70804ad, with migrations 0050 (apply grants l.362–364, l.795) and `app.has_role` (excludes a locked seat).

## Verdict

§1.4, §1.5 and the copy path hold as ruled. S14 is met: the copy writes as poly_app through `createAccountAt` (`lockParent` `FOR NO KEY UPDATE` plus the shape guard's `FOR SHARE`), into an entity that is not yet committed, so nobody else can see it or flip a parent in it. `apply_chart_template` still runs only from the entity-insert trigger. There are no must-fix lines. One line must be added to §1.5 (W1). The rest are tests.

## Must-fix

None.

## Ruling line to add

- **W1 (§1.5).** Append: "The `USING (true)` policies hold only while every row of the three tables is system data written by migrations. No login role gets INSERT, UPDATE or DELETE on them. A template saved from an entity's chart (the issue's third criterion) does not go into these tables under these policies. It needs its own ruling and a policy scoped to its owner first." Reason: the issue's acceptance criterion "save an entity's chart as a template" would put tenant account names into rows every user reads.

## Tests (red on a faulty build)

- **W2 (§1.4).** T6 as ruled. Also: as poly_app, `INSERT entity … chart_template = 'nope'` → 23503 (FK); `has_column_privilege('poly_app', 'public.entity', 'chart_template', 'UPDATE')` is false, and no role holds UPDATE on it (catalog). Red on a build that grants UPDATE or drops the FK.
- **W3 (§1.5).** Catalog: on each of the three tables, poly_app holds SELECT only, and the only poly_app policy is `FOR SELECT`. Red on any INSERT, UPDATE or DELETE grant, or on an `ALL` policy.
- **W4 (§1.6).** Catalog for `app.apply_chart_template(uuid, text, text)`: `prosecdef`, owner poly_journal, `search_path ''`, and EXECUTE held by its owner only. Check poly_app, poly_owner and PUBLIC by name: 0050 granted poly_owner and revoked it at l.795, so the new signature repeats both steps. The old signature is gone, and gate-check lists the new one. As poly_app, `SELECT app.apply_chart_template(<own entity>, 'trust')` → 42501. Red on a build that leaves EXECUTE with poly_app or poly_owner.
- **W5 (copy source).** T4 as ruled, plus a source where the caller's seat is locked. `app.has_role` refuses it, so the answer is the same `copy_source` and no entity is created. All five refusals have byte-equal bodies.
- **W6 (copy reach).** The copy reads the source only as poly_app under RLS, never through a definer (read at the build review). A copied `copy_row` text names only a row of the source, which the caller manages. The route log for a copy carries `entity_id`, outcome and counts, never a source account name (a log-absence test that asserts no `dropped`).
- **W7 (S14, forward).** If a later path inserts accounts as poly_journal into a committed entity, it locks each parent `FOR NO KEY UPDATE` first. Nothing in a70804ad does.

## Note for the architect (functional, not security)

§2.5(b) can fail in a case T3 does not test. Take a source account X that has been made contra and has accounts under it (added after the flip). In the target, X matches a template row that already has template children. `editAccount` must flip that row, and 0059's C3 refuses it. The result is `copy_row`, and the whole copy rolls back. T3's "flipped one contra" should include a contra account that has children.

## Addendum 4 (the 0060 backfill, read @ c87b4ec0)

Read against ruling Addendum 4 §2–§5 with its corrected order, `packages/db/src/migrate.ts`, `app.check_entity` (0003), `app.founder_holds_owner` and `entity_z91_founder_holds_owner` (0023), the entity policies (0003, 0007, 0014, 0023, 0034, 0042, 0044, 0050, 0055) and the brackets of 0023 and 0054.

### Verdict

Safe with one must-fix line (A4-1). The corrected order (named `SET CONSTRAINTS … IMMEDIATE`, then `DEFERRED`, then FORCE) is right. Reasons:

- **The bracket cannot be left open.** The runner applies every pending migration in one transaction, so any error (the postcondition, a 23514 from the founder check, 55006) rolls back the NO FORCE with everything else. Nothing in 0060 may issue COMMIT, and nothing does today.
- **Nothing else reads or writes the tables while FORCE is off.** `ALTER TABLE … NO FORCE` takes ACCESS EXCLUSIVE on `entity` and `entity_type` until the run commits, by which point FORCE is back. App and worker sessions wait. FORCE affects only the table owner, so it widens only statements that run as poly_owner in 0060's bracket. poly_backup is BYPASSRLS either way.
- **The two definers do not change under the migrator.** Both are owned by poly_authz, not the table owner. They read through poly_authz's own `USING (true)` SELECT policies (`entity_authz_read`, `entity_type_authz_read`, `membership_authz_read`), which hold with or without FORCE. `check_entity` re-validates and refills only a NULL `tax_classification`, which no stored row holds. `founder_holds_owner` only raises: on a Trust or Business whose founder no longer holds owner, the deploy fails with 23514 and rolls back. That is an availability case, not a security one.
- **`entity_type` needs the bracket.** poly_owner has no policy on `entity` or `entity_type`. Under FORCE, the UPDATE's `type_id IN (SELECT … FROM entity_type …)` reads zero rows, and the UPDATE writes nothing and raises nothing.
- **`SET CONSTRAINTS` must name the trigger, never ALL.** On a fresh database every migration runs in the same transaction, so ALL would also fire deferred events queued by earlier migrations (for example 0054's `check_import_opening`) before their own transaction is done. The ruling names the trigger and restores DEFERRED; keep both.

### Must-fix

- **A4-1 (§3, the postcondition can pass on a wrong result).** All three checks read through the same `entity_type` join. If `entity_type` is still FORCE (bracket missing, misordered or reverted), the count before is 0, the row count is 0 and no row is left. 0 = 0, so the backfill passes having done nothing. Production has no planted test to catch it. Add to the DO block, before the UPDATE: RAISE unless exactly 2 `entity_type` rows have `system_key IN ('trust','business')`, and unless every live entity's `type_id` matches a visible `entity_type` row (`count(*) FROM entity WHERE purged_at IS NULL` equals that count joined to `entity_type`).

### Tests (qa)

- **A4-T1 (55006).** §4's planted Trust and Business go through the real runner (one transaction, poly_migrator with SET ROLE poly_owner). The Trust has a founder seated as owner, so the founder check passes. Red on a build without the IMMEDIATE (55006), or with IMMEDIATE placed after FORCE.
- **A4-T2 (blind backfill).** The same plant, with 0060's `entity_type` bracket removed: the migration raises A4-1's error. Red on a build without A4-1 (it commits, and §4's `'bare'` assertion fails). This is the plant that shows A4-1 is live.
- **A4-T3 (bracket closed).** After the migration, the catalog has `relforcerowsecurity` true on `entity` and `entity_type`. Red on a build that drops either closing FORCE. Skip it if a FORCE catalog test already covers every RLS table.
- **A4-T4 (founder check fires).** Plant a live Business whose founder's owner row was lowered, bypassing the trigger as superuser. The migration fails with 23514 and the database is left at 0059, with FORCE still on. Red on a build that drops the `SET CONSTRAINTS … IMMEDIATE`, where the error would be 55006 instead.
- **A4-T5 (source pin).** 0060 holds `SET CONSTRAINTS public.entity_z91_founder_holds_owner DEFERRED` after its IMMEDIATE, holds no `SET CONSTRAINTS ALL`, and nothing but the UPDATE, its DO block and the two SET CONSTRAINTS sits between NO FORCE and FORCE. Red on a build that uses ALL, leaves the trigger IMMEDIATE, or adds a statement inside the bracket.

## Build read (0060 and the copy path, @ 870e7df7)

Read: `packages/db/migrations/0060_chart_templates.sql`, `packages/ledger/src/chart-copy.ts`, the three `/api/v1/entities` routes (create, `copy-preview`, `chart-templates`), `packages/tenancy/src/entities.ts`, `infra/postgres/gate-check.sql`, `packages/db/sql/definers.json`, `packages/tenancy/permission-matrix.json` and `tests/db/chart-templates-backfill.test.ts`. The bodies of `apply_chart_template` and `seed_chart` were diffed against their latest earlier bodies (0059 and 0050). Nothing was run: qa holds the db files.

### Verdict

Pass. There are no must-fix lines.

- **Backfill bracket.** It is as ruled, A4-1 included, with the catalog check on `relforcerowsecurity` before the visible-type and joined-count checks. The trigger is named in `SET CONSTRAINTS … IMMEDIATE`, then `DEFERRED`, before both FORCE statements. Nothing else sits in the bracket. Tests A4-T1 to A4-T5 are all present. Each mutant run (no IMMEDIATE → 55006; no `entity_type` bracket → raises) sits beside the planted green run that serves as its control.
- **Column.** `entity.chart_template` has a foreign key to `chart_template(key)` and the CHECK `chart_template_not_base`, which admits NULL on purpose (NULL means the type's template). poly_app gets `INSERT (chart_template)` only, and no role is granted UPDATE (W2). `createEntity` refuses any key outside the four before the INSERT.
- **Policies (W1, W3).** poly_app gets SELECT on the three tables and one `FOR SELECT … USING (true)` policy each. W1's limit is written into the migration comment and into the permission-matrix note.
- **Template writer (W4).** The old two-argument function is dropped, so 0050's `poly_owner` grant and revoke on it go with it. The new `(uuid, text, text)` is created under `SET ROLE poly_journal` as a definer with `search_path ''`. EXECUTE is revoked from PUBLIC and granted to no one, and gate-check and definers.json list the new signature. `seed_chart` keeps every step of its 0050 body; it only adds the chosen template ahead of the type's map. `apply_chart_template` drops no guard from its 0059 body: the template-exists check and the orphan check are both kept. Every call outside the function is schema-qualified.
- **Copy path (W5, W6).** The source is read as poly_app under RLS. `app.has_role(e.id, 'manager')` is the only definer called, and it returns a boolean. Every refusal (malformed id, unknown, purged, viewer, locked seat, non-member) is the same `404 copy_source`. The success log carries `entity_id`, `outcome` and the two counts. A row error is returned to the caller as `copy_row` (number, name, reason) and is not logged. Its message holds the number only, so a 500 path carries no source name either.

### Note (functional, not security)

`asRow` maps every error raised while a row is made to `copy_row` with reason `other`, a 40001 or a 42501 included. The transaction still rolls back, so nothing leaks. But a serialization failure reaches the user as a row fault, not as a retry. Refine the mapping only if qa sees it.

### Zero-width characters in account names (qa's finding)

Not a blocker for POLY-209; accepted for this loop, with a follow-up on POLY-189. The name rule (`NAME_CONTROLS` in `packages/ledger/src/chart.ts` and `ledger_account_name_text_check`) refuses control characters and bidirectional marks: the characters that reorder text (T-109). U+200B reorders nothing. What it can do is make two names that look the same and are stored differently. That lets a second "Rent" under the same parent pass `ledger_account_category_name_key (entity_id, parent_id, lower(name))`. Only a manager or owner of that entity can write the name, and the copy carries names only between entities the caller manages, so it is a lookalike inside one's own books, never a reach across entities.

Follow-up for POLY-189: refuse the invisible format characters U+200B, U+2060, U+FEFF, U+00AD and U+180E in account names, in both the route rule and the CHECK. Keep U+200C and U+200D (ZWNJ and ZWJ), which some scripts and emoji sequences need. Before the CHECK is added, count the stored rows that hold these characters (add it NOT VALID, then validate). Apply the same class to the other text fields that use `TEXT_CONTROLS`.

### Extension to f9fcd373 (changes since 870e7df7)

Pass, with no must-fix lines.

- **`asRow` (Addendum 6).** Only refusals become `copy_row`: a `LedgerInputError`, a `LedgerRefused`, or 23514, 23505 or 42501 found on the cause chain. Anything else is rethrown and reaches the 500 path. That path logs `err` as `{ type, code }` only (`packages/config/src/log.ts` `errOf`), so a pg `detail` holding a row's values (a 23502 "Failing row contains …") is never logged.
- **The copy's 201 `{ id, categories, others }`.** It returns counts of the caller's own copy, nothing new. The log carries `count`, an existing schema field. W6 holds.
- **Copy Preview has the same source check as the copy.** `copyPreview` calls the same `sourceTemplate` before it reads a single account. That check refuses a malformed id, an unknown or purged entity, or any caller for whom `app.has_role(e.id, 'manager')` is false. That covers a viewer, a non-member, and a locked seat (`has_role` returns `NOT app.seat_locked`), and it ranks owner at or above manager. The route answers each refusal with the same `refuse(404, 'copy_source')`, a failed `entityParams` parse included. Accounts are then read as poly_app under RLS, filtered to the source's `entity_id`.

Cases for the Copy Preview db test (qa): non-member, viewer, a manager whose seat is locked, a purged source, an unknown uuid and a malformed id each get 404 `copy_source`, with bodies byte-equal to one another and to the copy's 404. Owner and manager get 200. A source id in upper case answers the same as in lower case. The returned rows are exactly the source's copyable rows plus its base system rows, with no row of another entity the caller manages. The route writes no log line holding a source account name: a log-absence test that also asserts no `dropped`. Each case is red on a build that drops `sourceTemplate` from `copyPreview`, or swaps `'manager'` for `'viewer'`.

### Allowlists tripped by 0060's grants (qa's battery on 2b9de608)

All four are allowed, by exact entries only. These are the grants ruled in §1.4 and §1.5 (W1–W3), and each list already holds the same exemption for `tax_tag`. The invariant that makes them safe is W3: no login role writes the three template tables, and they hold no entity column. Each new entry's comment cites §1.5 and W1. Each entry is safe only while the W3 catalog test (SELECT only, the only poly_app policy being `FOR SELECT`) stays in the battery.

1. **per-entity-lock T10.** Exempt the three pairs by `(tablename, policyname)`, as `tax_tag_select` is exempted: `chart_template`/`chart_template_app_select`, `chart_template_account`/`chart_template_account_app_select`, `chart_template_for_type`/`chart_template_for_type_app_select`. No table-wide or name-pattern exemption.
2. **pgTAP 02 (C-13).** Add `insert:public.entity.chart_template` to the column-grant list. Add `chart_template:policy_trivial_for_app`, `chart_template_account:policy_trivial_for_app` and `chart_template_for_type:policy_trivial_for_app` beside `tax_tag:policy_trivial_for_app`.
3. **pgTAP 11.** Add `('public.chart_template','SELECT')`, `('public.chart_template_account','SELECT')` and `('public.chart_template_for_type','SELECT')`, and `('public.entity','chart_template','INSERT')`. Test 13 gains the three tables for their SELECT columns only. Canaries 17 and 18 change only to name these reads. Any canary that asserts no INSERT, UPDATE or DELETE on them, or no UPDATE of `entity.chart_template`, stays as written.
4. **sign-in-controls-pins.** Nothing to change: it is green again once 3 lands. Check that the planted run still bites 11 after the edit.

Narrower is not possible without breaking the chooser. A `has_role` or `visible_entities` filter has no entity column to bind to.

### Can a live Trust or Business fail 0060's founder check?

Not on a database written through the application and migrations. 0060 needs no extra step: if the check fails, it is reporting corrupt data, and the run rolls back to 0059 intact. Guards by name:

- **Demotion and leaving.** `membership_91_founder_holds_owner` (0023) is deferred and fires after every UPDATE or DELETE on `membership`, not only on entity writes. Lowering the founder's role or removing their row fails at commit with the same 23514.
- **A deleted user.** `membership_user_id_user_id_fk` is `ON DELETE no action`, so a user who holds a seat cannot be deleted. No cascade removes the owner row behind the trigger's back.
- **Rows older than 0023.** 0023's backfill set a founder on every live entity, and it raised if any was left without one. 0024's `entity_founder_tombstone_check` makes a founder NOT NULL on every live row. `entity_z91_founder_holds_owner` has checked every entity INSERT and UPDATE since.
- **Bypasses.** No migration disables either trigger, and none uses `session_replication_role`. Both are origin triggers, so they are skipped only in replica mode, which needs a superuser session, as in qa's old plants. A restore loads a dump of a database that already held the invariant.
- **The check reads the truth.** `founder_holds_owner` runs as poly_authz through its own `USING (true)` policies. FORCE cannot hide a row from it, so it cannot fail falsely.

The staging count, run read-only as a role that bypasses RLS (`poly_backup` or the superuser; as poly_owner under FORCE it would read 0 and prove nothing), expects 0:
`SELECT count(*) FROM public.entity e JOIN public.entity_type t ON t.id = e.type_id WHERE e.purged_at IS NULL AND t.system_key IN ('trust','business') AND NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.entity_id = e.id AND m.user_id = e.founding_owner_user_id AND m.role = 'owner');`
In the same session, a control count of live Trust and Business rows must be greater than 0. Otherwise the 0 above shows nothing.
