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
