# Standing fixtures

Checked against the tree on 2026-12-25.

**Database tests (`tests/db`)**
- `tests/db/helpers/tenancy.ts`: `seedTenancy` and the fixed `ID` users (owner, manager, viewer, outsider, owner2) with `entity` and `otherEntity`. Start every tenancy test here.
- `tests/db/helpers/cross-tenant.ts`: `crossTenantRows` returns `otherRows`, which must be 0, and `ownRows`, the positive control. Assert both.
- `tests/db/global-setup.ts` starts one container for the run. The `SERIAL` list in `tests/db/vitest.config.ts` holds the files that touch cluster state, port 3000 or timing; a new file of that kind joins it.
- Other helpers live in `tests/db/helpers/`: plan scans, page plans, the persona book, TOTP, a web server, and `rls-policies.json`.
- A TOTP code is captured once per test: the 30-second step races.
- Journal text cannot hold bidi or control characters, in replica mode too, and journal rows take no UPDATE. Hostile text for a screen test is mixed-direction Hebrew and Arabic with markup, inserted as a 'manual' entry. (POLY-206: the check from migration 0039 refuses bidi controls.)

**Browser tests (`apps/web/tests/e2e`)**
- `serve.ts` builds the database, seeds one signed-in user (`.auth/user.json`) and the entity "Shared Co", then calls each `*-fixtures.ts` seeder. A new feature adds its own seeder there.
- `support.ts` holds the rate-limiter slots; `client-address.ts` gives each worker its own address.
- Tests that switch server-wide state live in `connections.spec.ts` or its `*-cases.ts` files, because the switch leaks to the other worker.
- A test that lets a verification row expire lives in `rate-limit.spec.ts`, whose project runs after every other spec: BetterAuth deletes every expired row on any lookup. (POLY-88: another spec's request removed the expired hold and the test showed the wrong page.)

**Backup tests**
- `tests/infra/backup/ledger-seed.ts`: read it by hand when the chart, triggers or definers change.
