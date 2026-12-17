# POLY-202 validation (qa-engineer)

**Validated sha: 6be560bc7.** It holds the review-fix build 6291ca1ab, the unit plant runner (b13d45d0b) and docs-only commits (the arch review delta, ARCH 1.67.3 and its PDF). Clean tree, 2026-12-17. The run on 1b3d3f3f9, recorded here earlier, is superseded.

## Runs

| Run | Command | Result |
|---|---|---|
| Layers | `node scripts/layers/check.mjs`; `pnpm exec vitest run tests/layers` | exit 0; 1,511 tests |
| Lint | `pnpm exec eslint packages apps scripts/layers` | exit 0 |
| Generated output | `python3 scripts/cairn/check_dist_freshness.py --ci` | migrations and openapi fresh |
| Types | `pnpm exec turbo run typecheck` | 20 of 20 |
| Unit, per package | `pnpm exec turbo run test --force` | 18 of 19; @poly/import 82 tests. @poly/web failed once on a Vite dep-cache rename race (`ENOTEMPTY ... node_modules/.vite/deps_temp_*` in `alt-methods.test.ts`'s `createServer`), which is not this loop's code. Rerun alone, `apps/web` `pnpm run test`: 1,386 tests green |
| Cross-package | `pnpm exec vitest run -c tests/config/vitest.config.ts` | 108 passed, 15 skipped |
| CI config | `pnpm exec vitest run -c tests/ci/vitest.config.ts` | 1,334 tests, 93 s |
| Database | `pnpm exec vitest run -c tests/db/vitest.config.ts` with import-couple-staging, import-persona-link, import-poll, import-link-post, connections-list-route | 83 tests, 11 s |

The e2e suite was not run: the connections spec picks `Persona 1` by name. No migration.

## Time added, and the CI red on 86b3f8483

- CI run 50048410604 failed the unit job on the old speed test, which took 4,381 ms against a 2 s bound. That test generated ten years for all three profiles; it was replaced at df90b34cd, before this run, by one year for all three.
  - Here, run alone three times: 75, 76 and 76 ms.
  - The bound stays 2,000 ms, 26 times the local figure. CI ran the old test 7.8 times slower than this Mac (4,381 ms against 559 ms), which puts the new one near 600 ms there.
- No other time bound was added in this loop besides the database test's vitest timeouts: 20 s on the main test (654 ms here, 30 times) and 60 s on `beforeAll`.
- Unit: `couple.test.ts` and `persona-1-pin.test.ts`, about 1.2 s together. Database: `import-couple-staging.test.ts`, 5.0 s for 3 tests. Both jobs are capped at 15 min.

## Plants (each planted alone, its test run, the file restored)

- **Unit, 30 planted, 30 red** (`unit-plants.py`).
  - The 23 from the first build: registration, a person's card, household groceries, a contribution's missing arrival, the row amount, the fixture amount, the lag (unbounded, fixed, weekend send, weekend arrival), a leg outside the fixture, the four hard cases (the never-arriving send three ways), the arrival-only range, a range-dependent row, the seed (ignored, random), drift, the persona 1 hash.
  - Seven for the review fixes: the same-day transfer lags; the month-end send inside its month; groups missing; a group of two unrelated pairs; groups that ignore the amount; one key shared by both legs; the transfer id in a key.
  - Three first plants survived and were made stronger. The seed plant survived because the test checked provider ids, so the test was tightened. The weekend-send and unrelated-group plants survived because the plants themselves were too weak; the stronger plants turned the tests red.
- **Database, 4 planted, 4 red** (`db-plants.py`): 2h not registered; ingest drops one row; Ann seated on Ben's Person; Person not creatable.
- **Not planted:** the speed bound.

## The lead's checks, by my own reading of the rows (on 6291ca1ab)

- **Balances, 2020 to 2029, end of day.** No bank account goes below zero. The lowest are 2a checking $854.73, 2b checking $900.00 and 2h checking $5,979.04. Cards owe at most $2,938.17 (2a) and $2,005.10 (2b).
  - Savings only grow: 2a savings reaches $282,647 by 2029-12-31.
- **Every worker window `lastDays(T, 30)`, T from 2026-12-17 to 2027-12-17.** All 366 windows hold a $37.50 never-arriving send. They fall on Wednesdays, every 28 days.
- **Groups.** My own test says two pairs are swappable when their arrival rows match on provider, account, amount and payee and neither arrival would fall before the other's send. Every swappable couple of pairs with sends within 7 days shares a group, and every group member is swappable with another member. A group with an unrelated pair, a missing group and a group that ignores the amount each turn the test red.

## Criteria

| Criterion | Proving tests (`couple.test.ts` unless named) |
|---|---|
| 1. Two Persons with own accounts and salary; a Household with a joint account | › registers 2a/2b/2h; › each Person's salary and card; › the Household's joint account |
| 2. Transfers on both sides with the settlement lag | › each person's contribution into joint checking; › every expected pair has a row on each side; › lag 1 to 3 (0 for sameDay alone), no weekend leg; › a range that holds only the arrival |
| 3. Hard cases | › sameAmountOneWeek; › neverArrives; › betweenPeople; › bothToHousehold; › sameDay; › monthEnd; › every transfer row is one expected leg; › interchangeable groups; › no payload names its pair |
| 4. Same seed gives identical rows across the three; both sides agree | › same seed identical, another seed moves the draws; › overlapping ranges agree; › both sides of every pair agree; `persona-1-pin.test.ts` |
| 5. Staging | Left open, deferred to POLY-71. `staging-steps.md` (routes A and B, checked against 6291ca1ab) was run here by `tests/db/import-couple-staging.test.ts`; the run on staging is the Principal's. |
