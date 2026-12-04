# POLY-108 red run (qa-engineer, 108f)

## (d) U5 lint: `tests/layers/journal-sql.test.ts`
Run: `npx vitest run tests/layers/journal-sql.test.ts --exclude '.claude/**'` on c7635d98 + this file: 14 failed, 10 passed.
- Red, for the right reason (rule `poly/journal-sql-in-ledger` is not registered, so no report): the 13 refused cases (sql tag, plain, template, concatenated, `"journal_entry"`, `entity_journal_counter`, tenancy, worker, 2 x `.svelte`, `.mjs`, `.js`, `.cjs`) and the plugin/`layers.json` pin.
- Green today, by design: the 9 allowed cases (positive cases; they only mean something once the rule exists) and the "rule off" mutant row (it holds once the rule reports; with the rule absent it is trivially true).
- Wording gaps (rule id asserted only, no message): the rule's message text is not ruled. A column such as `journal_entry_id` and a `-- comment` inside a template are asserted as not reported.

## (b) ledger unit: `packages/ledger/src/custodial.test.ts`
Red: the import of `./custodial.ts` fails (module absent), 0 tests collected.
Gaps not asserted: the label text of a type group; `Totals.net` when there is no card.

## (a) db slice 1: `tests/db/custodial-tables.test.ts` (27), `custodial-seed.test.ts` (13)
Run: `npx vitest run -c tests/db/vitest.config.ts <both files> --exclude '.claude/**'` on the tip with this commit: 40 failed, 0 passed (a worktree needs `pnpm install` first, or the migrate step cannot find `@poly/config`).
Every failure is the absence of the build, none a harness fault:
- 42P01 `relation "public.custodial_account" does not exist`: every table, grant, RLS, mask, delete and truncate case (27 in the tables file, via psql or poly_app).
- 42703 `column ... nature_class does not exist` (the entity-nature index, the asset check, and the chart reads) and chart count 0 instead of 15 (created entity, fixture entities, replica-mode entity, sign-up Person).
- 42883 `function app.seed_chart() does not exist` (the direct-call case expects 42501; the definer pins read empty sets).
Two harness faults found and fixed on the first run (entity inserts as superuser need `tax_classification` and `founding_owner_user_id`); the rerun reds are the ones above.
Texts that are Postgres's own, not ruled: 23505 for `ledger_account_entity_nature_key` (`duplicate key value violates unique constraint "ledger_account_entity_nature_key"`) and 23514 for `ledger_account_nature_asset_check` (`new row for relation "ledger_account" violates check constraint "ledger_account_nature_asset_check"`); both follow from the ruled names.

## (a2) db slices 2 to 4 and the API, on origin's tip (no build): `npx vitest run -c tests/db/vitest.config.ts <files> --exclude '.claude/**'`
Seven files with `ledger-append-only`: 146 failed, 41 passed, 16 skipped. Every failure is the build's absence; none is a harness fault.
- `custodial-ledger` (22): 21 red: 42P01 `custodial_account` missing, 42703 `nature_class` / `tax_tag` missing, `parentNo` finds no seeded `11` (no seed). The 1 pass, "UPDATE stays exactly (name, parent_id)", is true today and guards the grant against widening.
- `custodial-backfill` (10): 1 red and 9 skipped: the setup step fails `the chain has 0035 and 0036` (no migrations), so no planted-clash case runs. They run when the migrations exist.
- `custodial-service` (40): 33 red, `L.createCustodialAccount is not a function` (and `createOtherAsset`, `natureTotals`, `LedgerRefused`); 7 skipped (the summary block's setup).
- `custodial-api` (49): 48 red: `Cannot find module .../custodial-accounts/+server.ts` (18), no page load (3), the rest the same module. The pass, "GET no session is 401", is the existing hooks gate answering before any route: a positive control, not a build test.
- `custodial-seed`, `custodial-tables`: 13 of 13 and 27 of 27 red, as in (a) (the 26/27 and 9/13 on backend's build are its own run).
- `apps/web/src/lib/api/custodial-contract.test.ts` (4): 4 red (no registry entry, no `openapi.json` path).
- `tests/db/pgtap.test.ts`: `04_tenancy.sql` test 18 (refuse_truncate 26) and `11_poly_app_grants.sql` red; 54 of 56 other files pass.
- `ledger-append-only.test.ts`: the three moved assertions are red (`[2,1,1,2]` received, `[2,1,1,17]` wanted); every other case in the file passes.

## (e) e2e: `apps/web/tests/e2e/custodial-accounts.spec.ts`
Written, not run: it needs the running server (`serve.ts` seeds `cus-owner`, `cus-viewer` and three entities). It is red by construction until the page loader exists: today the page draws none of the drawn figures. The lead runs it with the build; wording is DESIGN's, found by role and text (no test ids).

## Existing tests moved (ruling 9.2, seceng's table), for the build review
- `tests/db/ledger-append-only.test.ts`: lines 192, 193, 200, 259 (`rows(A)` at 192 and `rows(B)` at 193, 200, 259): `[2, 1, 1, 2]` to `[2, 1, 1, 17]`. The table names the `rows(B)` lines; `rows(A)` at 192 is the same shape on the other scratch entity, made through the same seed.
- `tests/db/pgtap/04_tenancy.sql:68`: 25 to 26, title gains the POLY-108 clause.
- `tests/db/pgtap/11_poly_app_grants.sql`: `want_tbl` +`public.custodial_account SELECT`; `want_col` +9 (3 ledger_account INSERT, 5 custodial_account INSERT, 1 custodial_account UPDATE name); the `role_table_grants` array +`public.custodial_account`; and the exclusion list of the `role_column_grants` check +`public.custodial_account` (that check lists tables holding column grants beyond table-level ones; a table-level SELECT shows there too, as for `entity` and `ledger_account`). The last is one more than the table names: seceng to tick.
- `tests/ci/db-areas.test.ts` and `infra/ci/changes.mjs`: the `tenancy` area gains `custodial-tables, -seed, -ledger, -backfill, -service, -api`.
Not touched (seceng rules each in "Build run 1"): pgtap 02 C-13, sign-in-controls-pins, ledger-numbering, matrix reverse coverage, ledger-migration R11 mutant.
