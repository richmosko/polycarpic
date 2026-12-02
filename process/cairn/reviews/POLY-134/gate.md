# POLY-134: build gate (qa-engineer)

Tip: 7f1f00ae (origin feature branch, all builders green; `git fetch` showed no newer commit). Merge base with `main`: dc184bef.
Machine quiet, one container suite at a time, `docker ps` empty before and after each. Commands are the ones `.github/workflows/ci.yml` runs.

## Result: green

| CI step | Command | Result | Time |
|---|---|---|---|
| cairn check | `scripts/cairn/cairn check` | pass | 0 s |
| experiments, bidi guards | `node infra/ci/check-experiments.mjs`, `node infra/ci/check-bidi.mjs` | pass (the tree has no literal bidi character) | 0 s each |
| Layer map | `node scripts/layers/check.mjs`; `pnpm exec vitest run tests/layers` | pass; 586 tests, 9 files (575 on main: +11 for B1, 10 fail fixtures and 1 pass fixture) | 23 s |
| ESLint | `pnpm exec eslint packages apps scripts/layers` | pass | 4 s |
| Typecheck, unit | `pnpm exec turbo run typecheck --force`; `pnpm exec turbo run test --force` (every task run, none cached; the first run served 16 of 19 from cache) | pass | 7 s, 15 s |
| tests/ci | `pnpm exec vitest run -c tests/ci/vitest.config.ts` | pass; 966 tests, 30 files (935 on main: +31, the bidi guard's 28 plus 3) | 92 s |
| tests/config | `pnpm exec vitest run -c tests/config/vitest.config.ts` | pass | 11 s |
| DB battery, tenancy and ops areas | web build, then `pnpm exec vitest run -c tests/db/vitest.config.ts` on `DB_TENANCY=true DB_OPS=true node infra/ci/changes.mjs --db-select` (17 files, including `web-server*` and `offers-api`) | pass; 630 passed, 1 skipped (631), the skip is the opt-in `S6` measurement (`POLY_MEASURE_S6=1`, in main too) | 155 s |
| Web e2e, whole suite, both projects | `playwright test --reporter=list` in `apps/web` | 203 passed, 0 failed | 9.0 min |

Not run: the `db_auth` and `db_migrate` areas (no change to a file they select), image, infra and deploy jobs (no file in their paths changed).

## Test time against main at the merge base (same machine, same hour)

| Suite | main dc184bef | tip 7f1f00ae | Change |
|---|---|---|---|
| tests/layers | 575 tests, 22 s | 586 tests, 23 s | +11 tests, +1 s |
| tests/ci | 935 tests, 88 s | 966 tests, 92 s | +31 tests, +4 s |
| DB battery, same 17 files | 629 passed + 1 skipped, 161 s | 630 passed + 1 skipped, 155 s | +1 test (B3), time inside the run-to-run spread |
| Web e2e | 203 tests (no e2e test added in this loop) | 203 tests, 9.0 min | none by construction; main not re-run |
| `@poly/db` migrations-check, `@poly/mail`, `@poly/web` unit | not timed alone | all inside `turbo run test` at 15 s | +69 migrations-check and a few mail and web cases |

Two runs, not a control series: the +4 s on tests/ci is one measurement and not a finding.

## After the gate: dcca7b5c

The tip moved to 07e701dc (dcca7b5c: the bidi guard matches extensions case-insensitively; test e4cf4add). Re-run at that tip: `node infra/ci/check-bidi.mjs` exit 0,
`vitest run -c tests/ci/vitest.config.ts` 978 passed (30 files), `cairn check` ok. Red reproduced on e4cf4add: 4 of 43 in `check-bidi.test.ts`
(`A.TS`, `B.Md`, `db/C.SQL`, `D.Svelte` holding a NUL byte "is still scanned" `[red if: the extension match is case-sensitive]`). Nothing else changed after 7f1f00ae.

## Re-run at the tip dbca8439

Changes since 7f1f00ae: devops-134's C1 (3c0adabc, red 0c8d8fd0: 7 of 39) and case fix, and my C5.3 test reorder (the plant now fails on `writes`, line 320). Re-run: `cairn check`, check-bidi, check-experiments exit 0;
`tests/layers` 586 passed (21 s); eslint pass; `tests/ci` 978 passed (91 s); `turbo run test --force` pass (14 s); `offers.spec.ts` whole file, 10 passed (57 s). The db
battery and the rest of e2e were not re-run: no file they read changed after 7f1f00ae (the bidi guard and `offers.spec.ts` are the only code that moved).

## Re-run at 99edfe87 (V1 fix 57d7db80 in the tree)

V1 red reproduced on 852cf08a (4 of 80), green 57d7db80. At 99edfe87: eslint pass; `pnpm --filter @poly/db check-migrations` pass; `turbo run test --force` pass (14 s);
`tests/ci` 978 (90 s); `tests/layers` 586 (22 s); `cairn check` ok; the `db_migrate` area, 11 files, 138 passed (43 s). The `@poly/db` package suite (`migrations-check.test.ts`, 80 tests) ran inside that forced `turbo run test` at 99edfe87, and `git merge-base --is-ancestor 57d7db80 99edfe87` holds: the run is at a tip that holds the V1 fix. The F1 reorder of C5.3 was gated at dbca8439 above.

## Records

Red runs: `red-run.md` (every build-now row and the two seceng conditions on B5, with sha, command and failing message). The web build used by
the database files was rebuilt at each sha before its run. Hand-off scripts and logs are in this worktree's `temp/` (not kept).
