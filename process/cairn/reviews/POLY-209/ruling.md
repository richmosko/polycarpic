# POLY-209 ruling: chart templates and chooser

Revision 2, frozen: any later change is a named addendum. Folds seceng's read (`seceng-209-read.md`: W1 in §1.5, W2-W7 in §7, the copy's contra order in §2) and the Principal's picker pick (§5).

Inputs: `inventory.md` @ 45c45199; the calls on `POLY-209.md` @ 43feefb2; rows `template-rows.md` @ f78bc359 (Trust 55, Corporation 70, approved by the Principal @ 4ace79dd); drawings `docs/DESIGN/styled-screens/chart-templates.html` and `design-system-spec.md` § Chart templates @ 9bad4f92; the picker pick on `POLY-209.md` @ ae143d57; POLY-215 `ruling.md` @ b1c810a4 (0059: `ledger_account.contra`, `chart_template_account.contra` with `chart_template_account_side_check`, poly_app `INSERT (contra)`, `apply_chart_template` copies `contra`, `createAccount` takes `contra?`).

**The build starts when 0059 is on main** and this branch has merged main. No guard edit: the shape guard, `journal_line_12_postable`, `check_import_entry` and the postable predicate are untouched.

## 1. Migration 0060 (`packages/db/migrations/0060_chart_templates.sql`, snapshot, journal)

1. **Tags.** INSERT into `tax_tag` every code the rows reference that it lacks: the 17 of design point 5, each in `investment_expense` except `section_1231` (`income`).
2. **Templates.** Add `chart_template` keys `trust` and `corporation`. Map `chart_template_for_type`: `trust` → `trust`, `business` → `corporation`; `holding` stays `bare`. Insert the 125 rows exactly as `template-rows.md` @ f78bc359 (number, name, parent_number, class, contra, tax_tag; side from class and contra, so the 0059 CHECK holds). Contra rows: Trust 3400; Corporation 1605, 3500, 4315.
3. **Label rows.** Corporation also holds three rows that carry a base row's system_key and number, parent NULL, the base row's class and side: 5000 "Operating expenses" (`investment_expense`), 6000 "Deductible contributions" (`deductible_expense`), 7000 "Non-deductible expenses" (`living_expense`). They are never inserted; they only name.
4. **Column (seceng reads this part).** `entity.chart_template text NULL`, FK → `chart_template(key)`, CHECK `chart_template_not_base` `(chart_template IS NULL OR chart_template <> 'base')`. `GRANT INSERT (chart_template) ON public.entity TO poly_app`; no role gets UPDATE on it. No backfill: NULL means "the type's template". 0050 applied the type map to every live entity, so `coalesce(chart_template, type map, 'bare')` is the template each live entity was seeded with.
5. **Reads.** `GRANT SELECT` on `chart_template`, `chart_template_account`, `chart_template_for_type` to poly_app, each with a `FOR SELECT TO poly_app USING (true)` policy. The rows are system data and hold nothing of a tenant. The `USING (true)` policies hold only while every row of the three tables is system data written by migrations. No login role gets INSERT, UPDATE or DELETE on them. A template saved from an entity's chart (POLY-233) does not go into these tables under these policies. It needs its own ruling and a policy scoped to its owner first.
6. **Apply.** DROP `app.apply_chart_template(uuid, text)`. CREATE `app.apply_chart_template(p_entity uuid, p_template text, p_names text DEFAULT NULL)` with 0059's body and two changes:
   - (a) When `p_template <> 'base'`, every row whose system_key is a `base` row's system_key is left out of the walk and of the INSERT. Otherwise its generated id becomes the parent of the group's children and is never inserted, and the guard refuses "parent is not visible".
   - (b) The inserted name is `coalesce((SELECT o.name FROM chart_template_account o WHERE o.template_key = p_names AND o.system_key = x.system_key AND x.system_key IS NOT NULL), x.name)`.
   - Owner poly_journal, definer, `SET search_path = ''`, REVOKE EXECUTE FROM PUBLIC, as 0050.
7. **seed_chart.** `v_t := coalesce(NEW.chart_template, <type map>, 'bare')`, then `apply(NEW.id, 'base', v_t)` and `apply(NEW.id, v_t)`.
8. **Standing lists.** Gate-check function owners: the new signature replaces the old one. Export lists: `entity.chart_template` if `entity` columns are listed there.

## 2. Server

- **`createEntity`** (`packages/tenancy/src/entities.ts`) takes `chart?: { template: 'person' | 'trust' | 'corporation' | 'bare' } | { copyFrom: string }`. With a template it writes `chart_template`; with none it writes NULL. Route body: `createEntityBody` gains `chartTemplate` (enum of the four) or `copyFrom` (uuid), at most one, strict.
- **The copy** (new `copyChart` in `packages/ledger/src/chart-copy.ts`). It runs in the creating transaction, as poly_app, in this order:
  1. Source check before the INSERT: not purged, and `app.has_role(source, 'manager')`. Anything else → `copy_source` (one refusal, 404 shape).
  2. Count the copyable rows. Over the cap (§4) → `copy_too_large`.
  3. Insert the entity with `chart_template` = the source's effective template (coalesce as §1.4).
  4. Copyable source rows: active, no system_key, no custodial_account_id, not under `legacy_expenses`.
     - A target row of the chart's own making *matches* a copyable source row when these are equal: number, parent number, tax_tag and **contra**.
     - Its parent must also be a system row or itself matched, so the test is recursive from the top.
     - An unmatched row therefore has no matched row anywhere under it.
  5. (a) Remove every unmatched target row, deepest first, through `removeAccount`. (b) Walk the source rows in depth order:
     - A matched row is renamed (`renameAccount`) when its name differs; nothing else about it changes.
     - An unmatched row is created under its mapped parent with the source's number, name, tag and contra.
     - A parent maps to the target row with the same system_key (system parent) or the same number.

     The copy never changes a row's contra flag. A template row whose flag differs from the source's is removed with its whole subtree and created again in depth order, so 0059's C3 (sub-accounts) and R7 (under a contra parent) never refuse.
  6. Any refusal → `copy_row` carrying the source row's number, name and reason, and the whole transaction rolls back.
- **The number is taken only here.** A non-exported `createAccountAt(tx, entityId, input & { number })` shares `createAccount`'s body. It checks the number against the P7 forms for the parent and refuses `bad_number`; P7 refuses in the database anyway. `CreateAccountInput` and `createAccountBody` gain no number.
- **Reads.** `chartTemplates(tx)`: the four built-in options with their counts and the type each suggests. `templateRows(tx, key)` for Preview. `copySources(tx)`: entities where the caller is manager or owner, with copyable counts (categories = income/expense; other accounts), a zero total marked. Copy Preview reuses `chartTree` on the source, filtered to copyable rows.
- **Picker data.** `postableAccounts` and `entryAccounts` rows gain `groupNumber`, `groupName` (the class root's row, its stored name) and `depth`. The picker is one searchable picker with collapsible group headers (§5).

## 3. Who builds what

| Who | Paths |
|---|---|
| backend-lead | `packages/db/migrations/0060_chart_templates.sql`, `meta/0060_snapshot.json`, `meta/_journal.json`, `packages/db/src/schema/{ledger,tenancy}.ts`, `packages/ledger/src/{chart.ts,chart-copy.ts,chart-types.ts,reads.ts,manual-reads.ts,index.ts}`, `packages/tenancy/src/{entities.ts,index.ts}`, `apps/web/src/routes/api/v1/entities/**`, `apps/web/src/lib/api/{schemas,registry}.ts`, `apps/web/openapi/openapi.json`, `infra/postgres/gate-check.sql`, `packages/ledger/export/lists.json` |
| frontend-lead | `apps/web/src/lib/entities/**` (field, list, notes, Preview, toasts, refusals), `apps/web/src/lib/accounts/**` (Find, disclosures, counts, tag labels and glosses in `copy.ts`), the grouped picker (§5) |
| qa-engineer | `tests/db/chart-templates*.test.ts`, `tests/db/chart-copy*.test.ts`, unit tests beside each module, `apps/web/tests/e2e/chart-templates.spec.ts` |
| product-manager | none left: the 17 tag names and glosses are in `template-rows.md` @ f78bc359, landed by frontend-lead verbatim |

## 4. Row cap

The cap is **500 copyable rows** (unmeasured). The largest built-in chart is 125 template rows plus base, so 500 is 4x headroom. qa measures at the tests-red gate:
- a 500-row source copied by `copyChart`, timed locally;
- the gate is that it finishes in at most 2 s.

If it takes longer, the cap becomes `floor(500 × 2 / measured seconds)` rounded down to a hundred, re-issued as an addendum. The cap is one exported constant that the refusal text reads.

## 5. Picker

One searchable picker with collapsible group headers, as drawn (`#picker`, `#picker-search`): search first; with nothing typed, a sticky header per group with its count, the current value's group open; typing gives one flat list of matches with paths. It is built from §2's picker data in every picker that lists postable accounts.

## 6. Texts tests pin

From `design-system-spec.md` § Chart templates @ 9bad4f92, verbatim:
- the field label;
- the four option names;
- the three help lines;
- the two caution sentences;
- the copy note;
- both created toasts;
- the three copy refusals, with `<cap>` = the §4 constant;
- the Preview foot line;
- the Find status lines.

Group names per §1.3. The skipped-contra toast is not built: 0059 lets Add account set contra, so a hand-added contra row is copied.

## 7. Tests that would pass on a wrong build

- T1. A Corporation created and only the 5000 name read: an apply that inserts the label rows fails the guard first. Assert entity creation succeeds and that 5150's parent is the base 5000 row (same id as `system_key = 'investment_expense'`), named "Operating expenses".
- T2. Template seeding tested as superuser: the guard and grants are skipped. Create each type through `createEntity` as poly_app, and assert row count = base + template and each row's number, parent number, class, side, contra and tag against `template-rows.md`.
- T3. Copy fidelity by count only: renumbering passes. Compare source and target row by row on (number, name, parent number, tag, contra, class) and the group names, The source has renamed, removed, inactivated and added rows. It also has a template row flipped to contra with accounts added under it after the flip, and a template child re-added under it with its template number. Red on a build that flips contra with `editAccount` (C3 refuses and the copy rolls back) or matches without the parent and contra terms.
- W2-W7: as `seceng-209-read.md` (this directory), each a test except W6's no-definer read and W7, which are read at the build review.
- T4. `copy_source` tested with a missing id only: a viewer member passes a wrong check. Refuse for a viewer, a non-member, a purged source, and a missing id, each with the same body and no entity created.
- T5. A number on `POST …/accounts` → 400 (strict body). `createAccountAt` is not exported from `@poly/ledger` (import test).
- T6. Raw `INSERT … chart_template = 'base'` as poly_app → 23514. `UPDATE entity SET chart_template` as poly_app → 42501.

## Addendum 1 (to qa-engineer-209; against `test-seam.md` @ ccaf151d)

1. **Names.** qa's assumptions stand.
   - `copyChart(tx, { name, type, tax, copyFrom })` → `{ id, categories, others }`. It calls `createEntity` (ledger may import tenancy) with `chart: { template: <source's effective template> }`, after the step 1-2 checks.
   - A `copy_row` `LedgerInputError` carries `row: { number, name, reason }`.
   - Route statuses: `copy_too_large` → 422 `{ code, cap }`; `copy_row` → 422 `{ code, number, name, reason }`.
2. **Code.** `copy_source` (404 `{ code: "copy_source" }`), as the ruling says. `not_found` in the brief is superseded.
3. **`reason` values** (a code; the UI maps it to the designer's words):
   - `bad_number`: a template row outside the four groups is recreated because its contra differs, and P7 refuses its 4-digit number to poly_app.
   - `duplicate`: a rename meets a sibling that still holds that name (two template rows' names swapped in the source).
   - `bad_name`: a source name that today's name rule refuses.
   - `other`: any refusal not listed.
   No other refusal is reachable on this path (parents are mapped active rows, tags come from the same groups, the target is unused).
   The four texts tests pin: `design-system-spec.md` § Chart templates @ 6bb8f313.
4. **Existing fixtures.**
   - Every helper or fixture on the head schema that creates a `trust` or `business` adds `chart_template = 'bare'` (raw INSERT) or `chartTemplate: 'bare'` / `chart: { template: 'bare' }` (API, `createEntity`), with the comment `POLY-209: bare keeps this fixture's chart as before 0060`. This includes `chart-fixtures.ts` (Chart Trust, Accounts Co), `tests/db/helpers/{chart,ledger,founder,invitation,job,locked,tenancy,chain,connections,export,posting}.ts` and `tests/infra/backup/ledger-seed.ts`.
   - Fixtures that run at a migration before 0060 are unchanged.
   - No existing count or expected number changes. The one exception is `tests/db/chart-templates.test.ts`'s type-map and key-list pins, which move to 0060's map.
   - An existing assertion still red after this is a finding sent to me, never edited.

## Addendum 2 (to qa-engineer-209; against `fixture-survey.md`, the record of 13 files by Addendum 1 and 37 by this addendum)

1. **No default only tests use.** The database default is the product's (§1.7), and a test-only default would run the suite on a schema production does not have. From 0060 on, every head-schema **fixture** (setup code, not the action under test) that creates a `trust` or `business` names `'bare'`, as Addendum 1 §4 does. Person, household and holding creates are unchanged; their templates do not change.
2. **37 more files get the same one-line edit** with the same comment: 13 e2e fixtures, `serve.ts`, and 23 `tests/db` files (31 sites). The survey's other 22 `tests/db` files were each checked against `fixture-survey.md`. In `entities-api` every create is the action under test (so are the refusal sites left in `identity-marker`, `second-step-challenge` and `tenancy`, files counted in the 23). `custodial-seed` gets the one edit point 6 rules. Nine plant the entity before 0060 (migration tests). In ten, the word `trust` is layout data. A pre-0060 planted entity reaches 0060 with `chart_template` NULL, as §1.4 rules. No shared helper in this loop; file it on POLY-187 as tooling.
3. **The action under test keeps the product default.** It stays as written and takes the type's template:
   - `entities.spec.ts`'s New entity dialog flows;
   - the API posts that test the request itself (origin, content type);
   - any create whose result an assertion reads as "what a new Trust/Business gets".
   A red there is a finding sent to me, never edited.
4. **Why bare for fixtures.** It keeps every count, free number and picker list meaning what it meant (a Corporation fixture takes 5050-5950, so an Add-account test would read 5050 as taken). It also keeps suite time: 70 guarded inserts per business fixture would otherwise be added.
5. qa's survey file goes into `process/cairn/reviews/POLY-209/fixture-survey.md` with the edits, as the record of the 73 files.
6. **Finding: `custodial-seed.test.ts:57`.** That test checks that the seed trigger fires in replica mode, not what a Business gets. Its INSERT names `chart_template` `'bare'` with the Addendum 1 comment, and `total(e)` stays 18. Passed over: keeping the default and expecting 88 (18 + 70). That would also make this test check the type map, which `chart-templates-rows.test.ts` already covers.
7. **Finding: the `bad_number` limit is intended.** It covers more than 1605 and 3400: any template row outside the four groups whose contra flag in the source differs from the template's. That is 1600, 1605 and 2200, Trust 3300-3320 and 3400, and Corporation 3300-3500.
   - A row whose parent is such a row is unmatched too. The first row refused is the one reported.
   - The text names the row and the reason (spec @ 6bb8f313, `bad_number`), and the user can change that account back in the source.
   - Lifting the limit means placing a 4-digit number outside the groups as poly_app, which reaches the shape guard. That decision goes with POLY-212 (renumbering) or POLY-233, not this loop.

## Addendum 3 (to backend-lead-209; §1-§2 checked against 0059 as merged, 89ef4ee4)

1. §1-§2 fit 0059 as merged:
   - The guard reads `contra`, with R2, R7 and R8.
   - `apply_chart_template(uuid, text)` already carries `contra` in its 12-column INSERT. §1.6's 3-argument function starts from that body.
   - The copy never fires C1-C5, because it never writes `contra` (§2 step 5).
   - `renameAccount`, `editAccount` and `removeAccount` all exist in `chart.ts`.
   - `createAccount` stores `parent.contra || i.contra`, so `createAccountAt` gets the source's flag right under a contra parent.
2. §1.8's standing lists, corrected:
   - `packages/db/sql/definers.json` line 129 moves to `app.apply_chart_template(p_entity uuid, p_template text, p_names text)`.
   - `infra/postgres/gate-check.sql` line 128 moves to `app.apply_chart_template(uuid,text,text)`.
   - `seed_chart()` keeps its entry in both.
   - `packages/ledger/export/lists.json` lists no `entity` columns, so it is unchanged.
   - No ledger trigger is added, so the drill list (`restore-lib.sh`) is unchanged.
3. Order inside 0060: DROP the 2-argument function before the CREATE. While both exist, a 2-argument call is ambiguous. No poly_owner EXECUTE grant: 0060 runs no backfill through it.

## Addendum 4 (to backend-lead-209 and qa-engineer-209; backend-lead-209's question on §1.4)

1. **§1.4 corrected.** Its claim "NULL is the template each live entity was seeded with" does not hold once 0060 moves Trust and Business off `bare`. Option (a) is taken: 0060 sets `chart_template = 'bare'` on every live Trust and Business, so the copy reads each source's true template. After 0060, NULL means the type's own template under 0060's map; only Persons made by `provisionPerson` and Household/Holding/user types can hold it.
2. **The statement.** One UPDATE, as poly_owner, inside a block that turns `entity` and `entity_type` to NO FORCE and back to FORCE in the next statements (0054's form): `UPDATE public.entity e SET chart_template = 'bare' WHERE e.purged_at IS NULL AND e.type_id IN (SELECT t.id FROM public.entity_type t WHERE t.system_key IN ('trust','business'))`.
   - It fires `entity_check` (a definer that re-validates the row) and the deferred `entity_z91_founder_holds_owner` (a definer, run by the SET CONSTRAINTS below). Neither changes anything.
   - No role gains UPDATE on the column.
   - **Order, corrected.** UPDATE, then the postcondition, then `SET CONSTRAINTS public.entity_z91_founder_holds_owner IMMEDIATE` (the founder check runs here; a failure aborts the migration), then `SET CONSTRAINTS public.entity_z91_founder_holds_owner DEFERRED`, then FORCE on `entity_type` and `entity`. Reason: the UPDATE queues that deferred trigger's events, and Postgres refuses ALTER TABLE on a table with pending trigger events (55006). The runner (`packages/db/src/migrate.ts:118`) applies every pending migration in one transaction, so the FORCE, or any later ALTER on `entity` in the same run, would fail on any database that holds a Trust or Business. An empty database never shows it; point 4's planted Trust and Business do.
3. **Postcondition, in the same block.** Count the live trust and business rows before the UPDATE. The UPDATE's row count must equal it, and no live trust or business may be left with `chart_template IS DISTINCT FROM 'bare'`. Otherwise RAISE, and the migration rolls back.
   - **Precondition (seceng A4-1), in the same DO block, before the UPDATE.** RAISE unless all three hold:
     - `pg_class.relforcerowsecurity` is false for `public.entity` and `public.entity_type`. This is read from the catalog, which RLS does not filter.
     - Exactly 2 `entity_type` rows have `system_key IN ('trust','business')`.
     - Every live entity (`purged_at IS NULL`) joins a visible `entity_type` row.
     The postcondition reads through the same join as the UPDATE. Under FORCE both would see 0 rows, and 0 = 0 passes on a backfill that did nothing.
4. **Tests (qa).** A migration test plants a Trust, a Business and a Person before 0060 and migrates to head. It asserts `'bare'`, `'bare'` and NULL. Copying the planted Business gives the base group names and adds and removes no template rows. Red on a build without the backfill.
5. **Scope and side effects** (the lead's questions):
   - The backfill covers live Trust and Business entities only. Purged tombstones are excluded: they hold `type_id` NULL, the WHERE leaves them out, and they are never a copy source. Person, Household, Holding and user-type entities stay NULL; their type's template is unchanged by 0060.
   - Of the entity triggers, only `entity_check` (BEFORE UPDATE) and the deferred `entity_z91_founder_holds_owner` fire on an UPDATE. Every other entity trigger is INSERT-only.
   - No `audit_event` row is written (no audit trigger on `entity`). `entity_write_seq` does not move (`entity_89_write_seq` is AFTER INSERT). The export does not change (`lists.json` lists no `entity` column).
   - qa's red is point 4 above: a Business planted before 0060 and copied after it keeps its own base group names, and gains or loses no template row.

## Addendum 5 (to backend-lead-209; qa-engineer-209's W6 red on bc6f9c41)

The copy's `entity.created` line logs `categories` and `others`. Neither key is in `packages/config/log.schema.json`, so the sanitizer drops both and writes `dropped: 2`. The fault is in the route, not the test.
- `apps/web/src/routes/api/v1/entities/+server.ts` logs `{ outcome: 'ok', entity_id, count: categories + others }`. `count` is an existing schema field (integer ≥ 0).
- The schema does not change. Adding fields to it is a control change for seceng, and this loop does not need one.
- `chart-copy-routes.test.ts:139` stays as written. It also asserts `count` = the 201 body's `categories + others`.

## Addendum 6 (to backend-lead-209 and qa-engineer-209; seceng's note @ 7013f65e on `asRow`)

The lead's reading holds. Addendum 1 §3's "`other`: any refusal not listed" means a refusal, not any error.
- `asRow` (`packages/ledger/src/chart-copy.ts`) turns these into `copy_row` and nothing else: a `LedgerInputError` (its code mapped to a reason, else `other`), a `LedgerRefused`, or a Postgres error whose SQLSTATE, found on the error or its cause chain as `messageOf` walks it, is 23514, 23505 or 42501.
- Every other error is rethrown unchanged: 40001, 40P01, a dropped connection, a programming error. The route then answers as for any other fault (the generic 500, logged with `err`).
- qa adds one test: a fault that is not a refusal, raised inside the copy (a test seam that throws a plain `Error`, or a forced 40001), is not `copy_row`. It reaches the route's 500 path, and no entity commits.

## Addendum 7 (to backend-lead-209, cc qa-engineer-209 and frontend-lead-209; qa's W6 count red @ 88b1b040)

- The copy branch of `POST /api/v1/entities` answers 201 `{ id, categories, others }`, the counts `copyChart` returns (what was copied; they feed the "Created … : <counts>, numbers kept." toast).
- The template branch keeps 201 `{ id }`. Its toast takes the counts from `chartTemplates`.
- `registry.ts` and `openapi.json` declare both shapes.
- qa's Addendum 5 assertion stands: the log's `count` = the body's `categories + others`.
- No account name is added to the body.

## Addendum 8 (to backend-lead-209 and qa-engineer-209, cc team-lead; seceng's note @ f057498f, the "no parent in the target" Error)

1. **Active under inactive is reachable.** Make the child inactive, then the parent (L2 is now met), then reactivate the child. `ledger_account_lifecycle` L4 clears `inactive_at` "with no condition" (0052, lines 362-368), and `setAccountInactive` adds no parent check.
2. **Active under custodial is not reachable.** R5 (every inserter) refuses any account under a custodial sub-account. `poly_app` holds no UPDATE (`parent_id`) (0050, line 138), and the parent lock refuses a move of a custodial account. qa points to the existing R5 test; no new one.
3. **The copy skips the subtree.** `copyable` in `accountsOf` (`chart-copy.ts`) becomes recursive: the row's own terms, **and** its parent is a system row or itself copyable. An active row under an inactive one is therefore not copied, the same as its parent.
   - `copySources` counts, Copy Preview and `copyChart` all read that one flag, so they agree.
   - The `Error('no parent in the target')` stays as an internal assertion. After this change it cannot fire, so if it does, the 500 is right.
4. **qa, one test.** A source with P inactive and its child C reactivated. The copy succeeds; C and P are absent from the target, from Copy Preview and from `copySources`' counts. Red on a build whose `copyable` is not recursive (that build answers 500).
