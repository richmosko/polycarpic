# POLY-108 red run (qa-engineer, 108f)

## (d) U5 lint: `tests/layers/journal-sql.test.ts`
Run: `npx vitest run tests/layers/journal-sql.test.ts --exclude '.claude/**'` on c7635d98 + this file: 14 failed, 10 passed.
- Red, for the right reason (rule `poly/journal-sql-in-ledger` is not registered, so no report): the 13 refused cases (sql tag, plain, template, concatenated, `"journal_entry"`, `entity_journal_counter`, tenancy, worker, 2 x `.svelte`, `.mjs`, `.js`, `.cjs`) and the plugin/`layers.json` pin.
- Green today, by design: the 9 allowed cases (positive cases; they only mean something once the rule exists) and the "rule off" mutant row (it holds once the rule reports; with the rule absent it is trivially true).
- Wording gaps (rule id asserted only, no message): the rule's message text is not ruled. A column such as `journal_entry_id` and a `-- comment` inside a template are asserted as not reported.

## (b) ledger unit: `packages/ledger/src/custodial.test.ts`
Red: the import of `./custodial.ts` fails (module absent), 0 tests collected.
Gaps not asserted: the label text of a type group; `Totals.net` when there is no card.

## (a) db slice 1: `tests/db/custodial-tables.test.ts`, `custodial-seed.test.ts`
Pending the container slot.
