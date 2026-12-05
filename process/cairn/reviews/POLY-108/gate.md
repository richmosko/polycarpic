# POLY-108 gate run (qa-engineer, 108f)

Tip under test: origin 4eb9e854 (everything built: (a) fixed in both layers, F1, the passkey fixture, numbering). One machine, nobody else running; no sleep in any run. Web build made first (`pnpm --filter @poly/web build`).

| Suite | Command (root unless noted) | Files | Tests | Wall | Result |
|---|---|---|---|---|---|
| tests/db, every file (parallel pool, serial pool, pgtap, web-server with the build) | `vitest run -c tests/db/vitest.config.ts` | 94 | 2,681 pass, 1 skip | 350 s | green. The skip is `web-server-limits` S6 slow reader, a measurement that runs only with `POLY_MEASURE_S6=1`. |
| packages/ledger, tests/layers, tests/ci | `vitest run packages/ledger tests/layers tests/ci` | 71 | 2,606 pass, 1 fail | 101 s | one flake, below; the three groups rerun alone: tests/ci 54 files 1,317; ledger and layers 17 files 1,290; all green |
| web unit | `vitest run` in apps/web | 66 | 700 | 12 s | green |
| tests/infra/backup (devops's drill and backup suite) | `vitest run -c tests/infra/vitest.backup.config.ts` | 10 | 178 | 755 s | green |
| web e2e, full | `playwright test` in apps/web | n/a | 277 | 263 s | green (after the passkey fixture fix) |
| planted faults, S0 to S6 | `temp/faults.py` | 36 faults | 36 red | 865 s | each fault red on the tests named below |
| `pnpm pre-pr` | | | | | below |

## Flakes
- `tests/ci/pre-pr-gitleaks` "the pin with a leading v, and the bare pin, both run": timed out at the default 5 s once under the full parallel run (it runs a stand-in gitleaks three times); passes alone, 16 of 16, and again in the tests/ci rerun. It is main's test, not this loop's; a timeout of its own would fix it.
- `tests/layers/structure` "web: its vitest tests run alone": red once (the inner web run had 2 failed files, 9 skipped); the log was not kept. Five reruns, alone and in the group, all green. Unexplained, not reproduced.

## Planted faults (each applied to the migration or source, the custodial db files and pgtap run, the file restored; the tree was clean after every run)
The migration faults are appended to 0036 or replace a line in it; app faults edit the schema, route or ledger module. A fault is "fired" when the run goes red on a test about that very condition, and the anchor text was found exactly once (the driver asserts it). Two plants first failed to fire and were replanted: a PUBLIC grant appended as `poly_owner` aborted the migration (it needs `poly_journal`); a tombstone-including backfill was masked by the temporary policy's own `purged_at IS NULL` (a second line of defence), so both lines are planted together; a mask in a log line was dropped by the logger's closed schema, so the fault uses an event name the schema lets through.

| Condition | Fault | Red tests (count) |
|---|---|---|
| S0.1 | `NO FORCE ROW LEVEL SECURITY` | custodial-tables owner/RLS pin, pgtap 02 (2) |
| S0.2 | seed function without `search_path`; EXECUTE granted to PUBLIC | seed definer pins, pgtap definer allowlist (4; 10) |
| S0.3 | ledger FK `ON DELETE CASCADE` | FK catalog pins (3) |
| S0.4 | no-truncate trigger dropped | truncate cases (4) |
| S0.5 / S1.5 | `poly_worker` granted SELECT; DELETE granted to `poly_app` | grant pins (1; 3) |
| S1.2 | INSERT policy admits a viewer | viewer INSERT cell (1) |
| S1.3 | UPDATE grant widened to `entity_id` | grant pins and the `entity_id` UPDATE cell (4) |
| S1.5 | row append-only trigger dropped; statement refusal dropped | live-entity `poly_purge` DELETE and DELETE cells (2; 2) |
| S1.7 | cross-entity FK dropped | cross-entity link, manager of both (4) |
| S2.1 | mask check dropped; at most 4; lower case allowed | mask cases, `'123'`, `'12345'`, lower case (7; 1; 1) |
| S2.2 | API mask schema accepts any length | canary POST 400 and no-row cases (4) |
| S2.5 | a log line carries the mask | the logging case (1) |
| S3 | UPDATE grant widened to `nature_class`; to `custodial_account_id`; INSERT grant loses `custodial_account_id` | one-refusal-per-column cases, grant pins (4; 4; 35) |
| S3.2 | parent lock ignores `nature_class`; ignores `custodial_account_id`; refuses every update | one case each (1; 2; 7) |
| S3.3 / S4.4 | parent lock left ordinary; seed trigger left ordinary | replica-mode cases (1; 3) |
| S3.8 | custodial nature unique index dropped | duplicate-nature cases (2) |
| S4.1 / S4.2 | seed trigger dropped; seed drops one row | 62; 21 |
| S4.5 | backfill skipped; backfill includes tombstones | backfill cases (4; 3) |
| S4.6 | clash pre-check removed | 17a clash cases (2) |
| S4 cleanup | temporary policy left; `poly_journal` SELECT on `entity` left; CREATE on `app` left | cleanup pins (2; 1; 2) |
| S6.10 | 42501 no longer mapped to `not_found` (service); the route rethrows it | viewer and non-member cases, API 404 cases (7; 4) |
| S6.9 | (covered by the mask-schema fault) | |

The drill's L4 fault rows (parent lock and seed trigger at `O`, dropped, disabled) are devops's tests in the backup suite above (178 green).

## Suite-time delta
The six new `tests/db/custodial-*` files add 161 tests and 24.7 s of summed test time out of 719 s (3.4 %) in the parallel pool; the 4 new mutants in `ledger-migration` and the page, view and ledger unit cases add under 1 s. A control run with those files excluded was not possible (the config's own file lists override a CLI exclude: two attempts ran all 94 files at 354 s and 355 s), so the whole-run wall of 350 s has no same-day control from this machine; the CI job times on main are the comparison.

## pre-pr, final (tip f63418d7: origin e85b3a4f, which holds SECURITY 1.37.0, plus the fixture change below; 268 s)
One step fails: the Compose pin (5.8.1 installed against the 5.7.1 pin), the known local red. Everything else passes, ESLint included.

The first pre-pr (on c83ffa7d) had a second red: `poly/journal-sql-in-ledger` refused `apps/web/tests/e2e/custodial-fixtures.ts:37`, which wrote `journal_entry` and `journal_line` SQL for the e2e opening balances. No allow entry (the lead's pick): the seed now makes its accounts and entries through `@poly/ledger` in the owner's session (`createCustodialAccount`, `subAccountFor`, `postEntry`), and `serve.ts` configures the db package and enters by `tenantBy`. After it: eslint clean on both files, the custodial spec 12 of 12, the full e2e 277 passed (262 s), pre-pr as above.

## Final sha
Gate tip f63418d7 for the suites that the fixture change touches (e2e, lint, pre-pr); the db, backup, unit and fault runs above were made on 4eb9e854 and no file they cover has changed since (the commits between are docs and this fixture).
