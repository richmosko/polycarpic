# POLY-129 Part 1: red runs (qa-129)

## 1. Before the build (no migration 0029, no entity routes, no registry), 2026-11-30, local Docker

| Command (from the repo root) | Result | Why red |
|---|---|---|
| `vitest run -c tests/db/vitest.config.ts` entities-api + entity-members | 115 tests: 3 pass, 112 red (entities-api 88 of 90 red, entity-members 24 of 25 red) | `app.my_entity_members()` does not exist; the route modules do not exist |
| the same runner, `tests/db/pgtap.test.ts` | `11_poly_app_grants.sql` tests 10 and 14 red | the function is missing from poly_app's EXECUTE set |
| the same runner, `tests/db/gate-check.test.ts` | the new RC row red | 42883: no function to revoke |
| the same runner, `tests/db/last-method-guard.test.ts` | 14/14 pass | S12 is a pin, not `[red]` |
| `pnpm --filter @poly/web exec vitest run src/lib/api/registry.test.ts` | 6 tests: 5 red, 1 pass (the scanner's own positive case) | no entity routes, no `registry.ts`, no `openapi.json` |
| `pnpm --filter @poly/web exec playwright test tests/e2e/entities.spec.ts --project=chromium` | 13/13 red; the seed and the build ran | the screen, the switcher and the API are not built |

The three db passes are existing behaviour the build must keep: health is public, a page still redirects with 303, and poly_app has
no read on `public."user"`.

## 2. Security tests against the fault (after the build)

A red run for want of the function or the route does not show that a test catches the fault. Section 2 records, for S1, S3, S5, S7
and S10, each guard removed from the built code, the tests that went red, and the guard restored. To be filled at build green.
