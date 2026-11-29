# POLY-170 validate gate (qa-170, 2026-11-29)

**Verdict: green.** One acceptance criterion stays open: the OOM-restart alert, pending the Principal's decision.

**Tested sha: `5fc05161`** (local runs and full CI dispatch). One test-only commit followed during the gate: `e977aada` (see "Red 5"). It changes `tests/db/auth-hash-busy.test.ts` only; that file then passed 39/39 on the branch with the later docs and tracker commits merged. The CI run below predates it.

Machine: arm64 Mac, Docker Desktop. Local Compose is 5.7.0, the pin is 5.7.1; CI ran the pinned one.

## Local, CI's commands on `5fc05161`

| check | command | result |
|---|---|---|
| tracker | `scripts/cairn/cairn check` | ok |
| pins, run expressions | `node infra/ci/check-pins.mjs .github infra/ci`; `node infra/ci/check-run-expr.mjs .github` | pass |
| secrets | `gitleaks git --redact --no-banner --log-opts "origin/main..HEAD" .` | 60 commits, no leaks |
| auth row | `eslint packages/auth`; `boundaries.test.ts`; `auth-row.mjs lint` | 12 passed (floor 11) |
| layers | `node scripts/layers/check.mjs`; `vitest run tests/layers` | 568 passed |
| lint, migrations, dist | `eslint packages apps scripts/layers`; `check-migrations`; `check_dist_freshness.py --ci` | clean, fresh |
| types | `turbo run typecheck --summarize` | 20/20 tasks |
| audit | `pnpm audit --audit-level high` | no high; 2 moderate |
| CI suite, all | `vitest run -c tests/ci/vitest.config.ts` | 28 files, 902 passed |
| compose policy | `node infra/lint/compose-policy.mjs --root .` | clean |
| infra lint fixtures, band test included | `vitest run -c tests/infra/vitest.config.ts` | 721 passed, 3 skipped (CI: 724 passed) |
| per-package unit | `turbo run test --summarize --force` | 19/19 tasks; auth 203, auth-app 30, config 443, web 393, db 59, worker 23, mail 12, tenancy 6 |
| cross-package | `vitest run -c tests/config/vitest.config.ts` | 100 passed, 15 skipped |
| db preflight | `vitest run -c tests/ci/vitest.config.ts` with the three db files | 140 passed |
| db battery, all areas | `vitest run -c tests/db/vitest.config.ts` | 70 files, 1712 passed, 1 skipped; `auth-row.mjs db` 43 and 40 |
| web e2e | `turbo run e2e --force` | 115/115, 2 workers, 5.6 m |
| image | `bash infra/ci/image.sh build`; `image.sh check polycarpic:ci` | pass |

## CI: full dispatch [46320652040](https://github.com/richmosko/polycarpic/actions/runs/46320652040) on `5fc05161`

Green, all 10 jobs, about 12 m 44 s wall (the lead's figure; head and job conclusions re-read with `gh run view`). It is the only evidence here for:

- **The two Python ops suites** (job `provision`, 6 m 01 s): operator tools 93 tests OK, `polycarpic-ops` CLI 673 OK; provisioning dry run 275 passed. A local hook (`test_run_guard`) refused the two `python3 -m unittest discover` commands; they were not reshaped, and the lead ruled that this job is the citation. devops-170's per-module runs are supporting evidence only.
- **`deploy-real`** (11 m 28 s of its 15 m limit): 28 passed, the standing burst check and `2-rollback` included.
- **Trivy**, image container tests (109 passed), backup and restore tests (112 passed), actionlint, the cairn suite.

Also in that run: e2e 115 passed (6.0 m, 2 workers), db 1712 passed and 1 skipped.

### The burst on the real deploy (MiB)

| limit file | limit | rounds | killed, restarts, `oom_kill` | peak | spare | rise at round 6 (band 75 to 112) | answers | sign-in after |
|---|---|---|---|---|---|---|---|---|
| staging | 256 | 12 | no, 0, 0 | 181.1 | 74.9 | 91.9 | 414 × 401, 3036 × busy 503 | 200 |
| prod | 256 | 12 | no, 0, 0 | 179.3 | 76.7 | 93.8 | 426 × 401, 3124 × busy 503 | 200 |

Health check failures: 0 of 175 and 0 of 178. This run's spare is not the worst case: the measured maximum is 197.2 (58.8 spare), with two health-check processes at once (`capped-amd64.md`). The no-cap red run is recorded there too (run 46319952650: band failed high at 162.2 / 160.2, spare 6.3 / 5.9).

## Security tests shown red on their faults

Each fault was a temporary edit, run, then reverted; the product tree matched `5fc05161` afterwards (`git diff HEAD -- packages apps infra` empty). "unit" is `pnpm --filter @poly/auth exec vitest run <file>`; "db" is `vitest run -c tests/db/vitest.config.ts tests/db/auth-hash-busy.test.ts -t "<group>"`. The numbers follow seceng's list.

| # | fault | command | red | what was seen |
|---|---|---|---|---|
| 1a | `createHashLimiter` default `cap = Infinity` | unit `hash-limit.test.ts` | 7 of 16: tickets bound, H5, H1, both H11 waits, unadmitted bound, H22 | 6 runs at once, not 2; a 7th ticket admitted |
| 1b | default `perAddress = Infinity` | unit, `-t "H15\|unadmitted\|H22"` | 3: H15, 12 unadmitted, H22 | a 3rd ticket for one key; 6 unadmitted tickets, not 2 |
| 2 | `HASH_CAP = 100` | db `H3` | 11 of 11 rows | all 12 answered by the route (401 × 12, 200 × 12, 400 × 12 or 403 × 12 by row), no busy 503 |
| 2b (extra) | run slot always free (`if (true)`), admission intact | db `H3` | 11 of 11 rows | peak 6 runs, not 2 |
| 3 | the ticket taken inside `inTransaction`, after the session lookup | db `R2 step 1` | 10 of 11 rows | a refused request took 2 to 4 pool clients, not 0. `/reset-password` stays green: it opens no transaction of ours |
| 4 | the `BUSY_HEADER` rewrite deleted | db `H8, H9` | the byte-compare | status 503, but `x-poly-busy: 1` leaves the process and `retry-after` is missing |
| 5 | `busyError` status `OK` (200) | db `H10` | 4: sign-up, change password, reauth, sign-in (only after `e977aada`) | the client still gets the 503 `AUTH_BUSY`; the transaction ends `COMMIT`, not `ROLLBACK` |
| 6 | `signal` dropped from `toRequest` | db `H11` | the listener disconnect test | after the client left: tickets 4, waiting 2, not 3 and 1 |
| 7 | the password check moved after the limited hash | db `H12` | 3 of 3 set paths | a listed password gets 503 `AUTH_BUSY`, not 400 `PASSWORD_TOO_COMMON` |
| 8 | `hashes: true` removed from `/two-factor/disable` | unit scan and shape; db `R2 step 1` | scan, shape, the marked-rows test, the disable row | `validatePassword` site reported unmarked; 4 pool clients taken |
| 9 | `import { scrypt } from 'node:crypto'` in `recent-auth.ts` | unit `common-password.test.ts -t "H2(b)"` | the source scan | the file is listed beside `hash-limit.ts` |
| 10 | a fifth field on the `auth.busy` line | unit `hash-limit.test.ts -t H22` | H22 | the extra key fails the exact-fields assert |

Added after the build and also shown red: B1 (`trustedProxies` added to `advanced.ipAddress`), and the dialog focus pins (4 red on `ed46a067`, green here).

### Red 5: the rows alone did not show the rollback

On `5fc05161`'s tests, fault 5 left all five H10 tests **green**. A probe showed the fault had applied: `/sign-in/email`, `/sign-up/email`, `/change-password` and `/second-step/reauth` answered 200 inside and did not roll back. No row changed because on these paths the library hashes before it writes. So "writes nothing" holds twice over, by that order and by the rollback, and only the first was tested. `e977aada` asserts that the refused request's transaction ends in exactly `ROLLBACK`; with it, fault 5 is red on 4 tests. `/reset-password` runs in no transaction of ours, so there the library's order is the only guard, and its token test covers it.

## Suite time: db battery, same day, same machine, nothing else running

| tree | files | tests | vitest duration | wall |
|---|---|---|---|---|
| `main` @ `810f243c` | 69 | 1673 + 1 skipped | 296.8 s | 4 m 58.6 s |
| `5fc05161` | 70 | 1712 + 1 skipped | 316.5 s | 5 m 18.1 s |
| delta | +1 | +39 | **+19.7 s (+6.6%)** | +19.5 s |

One run each, so the run-to-run spread is not measured. The one new file takes 28.5 s when run alone; it runs in the parallel project (3 workers). No new CI job.

Web e2e now runs 2 workers locally, as CI's runner already did (H15: one address holds 2 tickets, and every test browser shares one address). CI: 104 tests in 6.0 m before this loop (run 46307676610), 115 tests in 6.0 m here. No `main` e2e control was run.

## Open and not blocking

- **The alert criterion:** open, pending the Principal.
- The sign-in-failure alert (SECURITY, more than 20 in 10 minutes) is not built. H10 therefore shows that a busy sign-in makes no session and no `app.sign_in_record` row, and answers 503, not 401.
- By H15, a third password request from one address at the same moment gets the busy answer, so people behind one home address share two places.
- `auth`'s peak on the staging box is still to be read after the deploy.
- Local e2e runs repeatedly left their Postgres container (`poly83-qa-*`) running after the suite ended; I reported each to the lead and removed none. The cause was not measured.
