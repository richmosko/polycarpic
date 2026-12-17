# POLY-202 validation (qa-engineer)

Every run below is on **1b3d3f3f9** (backend-lead's build 86b3f8483 plus the test and step commits above it), with a clean tree, on 2026-12-17.

## Runs

| Run | Command | Result |
|---|---|---|
| Layers | `node scripts/layers/check.mjs` and `pnpm exec vitest run tests/layers` | green, 1,511 tests |
| Lint | `pnpm exec eslint packages apps scripts/layers` | exit 0 |
| Generated output | `python3 scripts/cairn/check_dist_freshness.py --ci` | migrations and openapi fresh |
| Types | `pnpm exec turbo run typecheck` | 20 of 20 |
| Unit, per package | `pnpm exec turbo run test` | 19 of 19; @poly/import 78 tests |
| Cross-package | `pnpm exec vitest run -c tests/config/vitest.config.ts` | 108 passed, 15 skipped (unchanged by this loop) |
| CI config | `pnpm exec vitest run -c tests/ci/vitest.config.ts` | 1,334 tests, 89 s |
| Database | `pnpm exec vitest run -c tests/db/vitest.config.ts` with import-couple-staging, import-persona-link, import-poll, import-link-post, connections-list-route | 83 tests |

The e2e suite was not run: the connections spec picks `Persona 1` by name, and the three new radios do not change that choice. No migration in this loop.

## Time added

- Unit: `couple.test.ts` and `persona-1-pin.test.ts`, about 0.9 s together; the unit job's cap is 15 min.
- Database: `import-couple-staging.test.ts`, 4.7 s for 3 tests; the db job's cap is 15 min.

## Plants

Each fault was planted alone, its test run, and the file restored.

- **Unit, 23 planted, 23 red.** Runner: `unit-plants.py`, with one or more plants per test of `couple.test.ts` and one for the pin. Two of the first plants survived, and both survivors were fixed:
  - "Another seed differs" passed only on provider ids. The test now compares the rows without ids, and the plant (`draw` ignores the seed) is red.
  - Removing only the weekend roll could not put a leg on a weekend. The stronger plant (a send posts on its own weekend day) is red.
  - Covered plants: registration, a person's card, household groceries, a contribution's missing arrival, the row amount, the fixture amount, the lag (unbounded, fixed, weekend send, weekend arrival), a leg outside the fixture, each of the four hard cases (the never-arriving send three ways), the arrival-only range, a range-dependent row, the seed (ignored, random), drift, and the persona 1 hash.
- **Database, 4 planted, 4 red.** Runner: `db-plants.py`.
  - 2h not registered.
  - Ingest drops one row: the per-account counts go red.
  - Ann seated on Ben's Person: the separation test goes red.
  - Person not creatable: route A goes red.
- **Not planted:** the speed checks, which are timing bounds (< 2 s).

## The lead's two checks, by my own reading of the rows

- **Balances over the whole history, 2020 to 2029, end of day.** No bank account goes below zero. The lowest are 2a checking $874.73 (2020-05-07), 2b checking $700.00 (2020-01-13) and 2h checking $5,854.37. Cards owe at most $2,938.17 (2a) and $2,005.10 (2b).
  - Note: savings only grow. 2a savings reaches $270,647 by 2029-12-31 and 2b savings $141,144. That is plausible but large; it changes nothing for matching.
- **Every worker window `lastDays(T, 30)` for T from 2026-12-17 to 2027-12-17.** All 366 windows hold a never-arriving send of $37.50 out of 2a checking. The sends fall on Wednesdays, every 28 days. `couple.test.ts` also checks every window from 2024-01-01 to 2027-12-31.

## Criteria

| Criterion | Proving tests |
|---|---|
| 1. Couple profile: two Persons with their own accounts and salary, a Household with a joint account | `couple.test.ts` › the three profiles (registers; each Person's salary and card; the Household's joint account) |
| 2. Transfers on both sides with the settlement lag | › each person's contribution; › every expected pair has a row on each side; › the lag is 1 to 3 business days, no weekend leg; › a range that holds only the arrival |
| 3. Hard cases | › sameAmountOneWeek; › neverArrives; › betweenPeople; › bothToHousehold; › every transfer-category row is one expected leg |
| 4. Same seed gives identical rows across the three; both sides agree in amount | › the same seed gives identical rows, another seed differs; › overlapping ranges agree; › both sides of every pair agree; `persona-1-pin.test.ts` (persona 1 unmoved) |
| 5. Staging: steps written and run once | `staging-steps.md` (routes A and B); `tests/db/import-couple-staging.test.ts` ran route B whole and route A's create-Person step through the real routes, on a fresh database. **Not run on staging: that run is the Principal's.** |
