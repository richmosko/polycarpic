# POLY-168 — gate (qa-engineer, 2026-11-29)

**Result: green.** Build, tests and every red below.

**Tested sha: `085979b0`.** It is `e1874a91` (build `86bb2707` plus the lint and type fix in the new tests, merged with origin) plus one line that reorders three values in one test. The full runs and the image are from `e1874a91`; `tests/db/provider-routes.test.ts` was rerun whole at `085979b0` (34/34).

## Runs (macOS, local)

| CI job | Command | Result |
|---|---|---|
| lint | `eslint packages/auth`; `vitest run packages/auth/src/boundaries.test.ts` (JSON) + `auth-row.mjs lint` | clean; 12 passed (floor 11) |
| lint | `scripts/layers/check.mjs`; `vitest run tests/layers --exclude .claude/**` | clean; 568 passed |
| lint | `eslint packages apps scripts/layers`; `check-migrations`; `check_dist_freshness.py --ci` | clean (red before `1d426cd3`: 2 errors in the new tests) |
| lint | `turbo run typecheck` | 20/20 (red before `1d426cd3`: 2 errors in `route-policy-shape.test.ts`) |
| lint | `pnpm audit --audit-level high`; `audit-exemption.test.ts` | 2 moderate, none high; 10 passed |
| lint | `vitest run -c tests/ci/vitest.config.ts` | 895 passed, 87.8 s |
| lint | `compose-policy.mjs --root .`; `vitest run -c tests/infra/vitest.config.ts` | clean; 715 passed, 3 skipped |
| guard | `check-pins`, `check-run-expr`; `gitleaks git --log-opts origin/main..HEAD` (23 commits) | clean; no leaks |
| unit | `turbo run test --force` | 19/19 tasks, 15.0 s (auth 181, auth app 30, web 384) |
| unit | `turbo run e2e --force` (whole web e2e) | 104 passed, 5.0 m |
| unit | `vitest run -c tests/config/vitest.config.ts` | 100 passed, 15 skipped |
| db | preflight (3 `tests/ci` files); web build; whole battery (the lockfile change selects every area) | 140 passed; 69 files, 1673 passed, 1 skipped, 309.3 s |
| db | `auth-row.mjs db` | 43 (floor 43), 40 (floor 40) |
| image | `image.sh build`; `image.sh check polycarpic:ci` | both green |
| P18 | grep for `12 characters`, `minlength={12}`, `minlength="12"`, `[12, 128]` over apps, packages, tests, docs | 3 hits, all "512 characters"; no password rule |

**Not run here:** Trivy (CI only); the image job's container tests (`tests/infra/vitest.image.config.ts`) and backup suite; `deploy-real`; the pinned-Compose version check; actionlint (no workflow change). No new `tests/db` file, so `DB_AREAS` is unchanged.

## Suite time against main (`6f2ab18e`, same machine, same day, one run each)

| Suite | main | branch | delta |
|---|---|---|---|
| db battery | 1654 tests, 294.3 s | 1674 tests, 309.3 s | +20 tests, +15.0 s (+5%) |
| `provider-routes.test.ts` alone | 14 tests, 5.4 s (single file) | 34 tests, 12.5 s (inside the battery); 17.1 s wall as a single file | +20 tests |
| `turbo run test` | 14.1 s | 15.0 s | +0.9 s |
| `tests/ci` | 890 tests, 83.5 s | 895 tests, 87.8 s | +5 tests, +4.3 s |

One run each, so the time deltas are indicative, not a measured trend. The e2e suite (+3 cases) has no main control.

## Reds (P22.7 and seceng's list)

Each fault was put in the tree (or in a copy of the image), the named tests failed, and the fault was removed.

| Fault | Red |
|---|---|
| P8: `SET_PATHS` key removed, every endpoint hash checked | sign-in sameness: unknown and password-less address answer 400 `PASSWORD_TOO_COMMON`, known answers 401 `INVALID_EMAIL_OR_PASSWORD` |
| P9: wrapper off | 12 tests; on `/reset-password` the listed password answers 200 `{status: true}` (token used), likewise sign-up and change (200); P16 and P17 on all paths |
| P6: code-point check removed | 3 tests (all paths): 5 emoji answer 200, not 400 `PASSWORD_TOO_SHORT` |
| P17: password added to the log fields | 3 tests (all paths): the event carries `value` |
| P16: hash before the refusal | 3 tests: the hasher received `  QWERTYUIOP ` and `123456789 ` |
| P10: a check before the lookup (before-hook) | existing address answers 400 `PASSWORD_TOO_COMMON`, not 422 `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL` |
| P19: `password.verify` checks the list | stored listed password answers 401, not 200 |
| P13: empty-set guard removed | `isCommonPassword` returns `false` |
| S1: planted `ctx.password.hash(` in a non-test file | the own-source scan names the file |
| P5: `toLowerCase` / `trim` / NFKC (to NFC) removed | 2 / 2 / 3 unit tests |
| P5: substring match | the whole-value test |
| R3.4: loader digest check removed | "one entry altered" loads |
| P11: `import 'node:http'` | the import-list test |
| R1.2, P7: `setsPassword` removed from `/reset-password` | 5 tests: `SET_PATHS`, route shape, library hash-site table |
| R1.4d: plugin not installed | 4 tests in `options.test.ts` and `dist-enumeration.test.ts` |
| P12: start-time load removed | all four (missing, empty, altered, short count): start reaches the pool |
| P12: CLI `check-config` without the list check | the entry-point test |
| P14: web source names the loader | the source test |
| P12, **built image**, real entry point: list missing, empty, altered, short count | each: start exits 1, `auth.refused` `CommonPasswordListError`; `check-config` exits 1, `check-config: the common-password list is missing, unreadable or not the pinned file`. Control image: `check-config` 0 and silent; start gets past the list to the database step (`WrongRoleError`, no database) |
| P3, **built image**: licence removed | `image.sh check` fails: "the common-password list or its licence is missing" |
| P14, **built image**: a list entry written into the web build | `image.sh check` fails: "a list entry is in the web build ... (grep 0)" |
| Built image: list missing or altered | `image.sh check` fails first at the older sign-in start smoke. With that line disabled for the run, the new file block fails on missing, and with both disabled the new load check fails on altered (`CommonPasswordListError`) |

Seen red before the build (at `c0563700` and `3df45bb3`): the module, minimum 10, plugin list, route flags, the direct `@better-auth/core` pin, page lines, `check-config`, and the `image.sh` checks (fake docker).

**Not isolated:** the loader's empty, count and own-normalise guards sit behind the digest check, which refuses the same files first, so removing one of them alone turns no test red.

## Changes to my tests after the build

- No placeholder is required on the reset page (copy hand-off and DESIGN 5.15; ux-designer confirmed in `design-review.md`).
- The page unit test now checks `passwordRefusal(code)`, not exported line constants.
- The image-check test reads a list entry held in a shell variable.
- The log field is `route`: the log schema drops `path`.

## Browser coverage

Sign-up refusals in e2e come from the real service. The reset page's three refusals are stubbed answers (the harness has no real reset token); the real `/reset-password` refusals are in the db tests. The change-password dialog is not built (POLY-155).
