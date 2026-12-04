# POLY-107 red run (qa-engineer)

## Slice 1: tests/db/ledger-tables.test.ts (tables and balance)

Run on the branch tip with no build: `pnpm vitest run -c tests/db/vitest.config.ts tests/db/ledger-tables.test.ts --exclude '.claude/**'`.
Result: 18 failed of 18, every one by `42P01 relation "public.<table>" does not exist` (or the catalog query returning no rows). The fixture itself
(migrate, tenancy seed, withSession) runs clean up to the missing tables. Mutants for the cases that pass at once are recorded below once the build lands.
