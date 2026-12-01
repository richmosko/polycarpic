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

A red run for want of the function or the route does not show that a test catches the fault. Each fault below was planted in the
built code in qa's worktree, the named tests run with `-t`, and the file restored with `git checkout`; nothing was committed.
Built code at 33928b51 or earlier (the guards are unchanged since). While the build's code was `forbidden_origin` (806c42d2 to
1efaaf45), the origin faults set the code to the ruled `cross_origin` so that only the fault could turn a test red.

| # | Condition | Fault planted | Ran / red | What went red |
|---|---|---|---|---|
| 1 | S1 | `lowerMember`: the rank condition removed from the WHERE | 25 / 8 | the S1 raise-and-same-role test (the other 7 were the code-name mismatch then at the tip) |
| 2 | S1 | `lowerMember` and `removeMember`: `user_id <> app.current_user_id()` removed | 3 / 2 | both own-row tests, PATCH and DELETE |
| 3 | S3 | 0029: the visibility test replaced by `true` | 16 / 5 | viewer-own-row (definer and API), purged entity (its second entity), both S3 tests |
| 4 | S3 | 0029: `app.has_role` replaced by a copy on the definer's own join | 8 / 1 | "S3: the test is app.has_role itself, not a copy" |
| 5 | S5 | 0029: strip `[[:cntrl:]]` only | 15 / 11 | the nine bidi code points, the API name test, the cap-after-strip test |
| 6 | S7 | hooks: an absent Origin passes | 17 / 1 | "no Origin header" |
| 7 | S7 | hooks: the Origin check removed | 17 / 8 | the seven bad origins and the forged form post |
| 8 | S7 | hooks: the content type matched by substring | 17 / 2 | `text/plain; x=application/json`, `application/jsonp` |
| 9 | S7 | hooks: the content type check removed | 17 / 6 | all six non-JSON types |
| 10 | S10 | 0029 also disables `membership_05_second_step` | 8 / 8 | every unenrolled create, all eight type and classification pairs |
| 11 | S10 | `createEntity`: the `second_step_required` mapping removed | 8 / 8 | the same eight |

S1's `{role:'owner'}` answers 400 from the strict schema; the published schema is pinned in `openapi-contract.test.ts`.

### 2a. S13, step-up on lower and remove

The backend's fix (12224fe3) landed before the tests (e853717f), so the red run is at e853717f with the check taken out in a
scratch edit that was then discarded: both `await requireStepUp(tx);` lines removed from `packages/auth/src/web.ts`
(`lowerMyMember`, `removeMyMember`). `entities-api.test.ts -t "S13|S14"`: 10 ran, 7 red.

| Red without the check |
|---|
| no stamp: 403 `step_up_required`, rows unchanged, no `audit_event` |
| 301 s refused, 299 s passes |
| another session's fresh stamp does not count |
| a future stamp is refused |
| order: before 409 `multi_owner` |
| order: before 409 `founder` |
| order: before 404 (non-member, nonexistent, own row, raise, manager) |

The three that stayed green are not about the check's presence: S14, "the body is judged first" and "creating and reading need no
step-up". Green at the tip is in the verdict's full run.

### 2b. L1 (seceng security review @ 7e587dd9): bidi controls in an entity name

At e86eb2a2, before the fix, without a container: a scratch parse of `createEntityBody` (not committed) admitted a name carrying
each of U+202A–U+202E and U+2066–U+2069, 9 of 9. The database cases are in `entities-api.test.ts` (nine code points, and the
positive with non-ASCII names). Run at b1c38acc with the fix's pattern put back to the old one: 10 ran, 9 red; restored, 10 of 10.

## 3. Criterion 7: the freshness step goes red on a stale openapi.json

CI's command, `python3 scripts/cairn/check_dist_freshness.py --ci`, at 329334c0:

| Tree | Result |
|---|---|
| clean | exit 0, `openapi: fresh` |
| one summary string in `apps/web/openapi/openapi.json` changed, uncommitted | exit 1, `uncommitted-src-changes` (red for the dirty tree, so not the proof) |
| the same change in a temporary local commit (dropped afterwards, never pushed) | exit 1, `openapi: stale: ... openapi.json (content differs)` |

## 4. The one change to the db runner: `oxc: { tsconfig: false }`

`tests/db/vitest.config.ts` now sets it, because `entities-api.test.ts` imports web's `hooks.server.ts` and routes. Their
transform reads `apps/web/tsconfig.json`, which extends `$app/tsconfig`, a file only `svelte-kit sync` writes; without the
setting every API test fails with `TSCONFIG_ERROR: Tsconfig not found`. `apps/web/vitest.config.ts` already sets the same. The
effect on the other files is judged by the full `tests/db` run (the verdict).
