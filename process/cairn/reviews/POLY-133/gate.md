# POLY-133 build gate (qa-engineer)

Gated sha: `f73c95dc` (tip when the final run started; the first pass, at `a7e978f9`, is kept below as the pre-fix reading). Merge base with `main`: `561b7f6c`. Machine quiet at start (`docker ps` empty); one run at a time.

## Commands run (the jobs this change touches; each exits 0)

| CI job / step | Command | Result |
|---|---|---|
| lint: auth row | `pnpm exec eslint packages/auth`; `pnpm exec vitest run packages/auth/src/boundaries.test.ts` | clean; 12 passed |
| lint: layer map | `node scripts/layers/check.mjs`; `pnpm exec vitest run tests/layers` | clean; 575 passed |
| lint: ESLint | `pnpm exec eslint packages apps scripts/layers` | clean |
| lint: CI scripts | `pnpm exec vitest run -c tests/ci/vitest.config.ts` | 934 passed |
| lint: types | `pnpm exec turbo run typecheck --filter=@poly/web --filter=@poly/auth` | 0 errors, 0 warnings |
| unit: per-package | `pnpm exec turbo run test --filter=@poly/web --filter=@poly/auth` | web 605, auth 253 passed |
| unit: web e2e | `pnpm --filter @poly/web exec playwright test --reporter=list` (apps/web) | 203 passed, 543 s |

Not run: the `db` battery. `packages/auth/src/web.ts` gained `myShell` (3 lines, composing `entitiesOf` and `membersOf`; no SQL, no migration); no `tests/db` file or auth test references the entity reads by name, so the db job's own run on the PR is the check.

## e2e time against main at the merge base

| | tests | wall time |
|---|---|---|
| `main` @ 561b7f6c (clean worktree, same machine) | 181 | 536 s (8.9 min) |
| feature @ a7e978f9 | 203 | 544 s (9.0 min) |

+22 tests, +8 s: inside the ruling's guard (at most +60 s). The CI step cap is 10 min; devops's POLY-133g shards it.

## What the gate found and where it went

Earlier full run at 7ccd2c51: 189 of 197 passed. Seven failures were test-side and fixed in 00231cca: the `?entity=` carrier changes the URL patterns in `shell-geometry`, `sign-in-flow` and `second-step` specs, "Actions for Kai Mosko" matched twice after the Zulu Crowd seed (`offers.spec.ts`), and Nora's session ends when her own spec enrols (a new `solo` user serves the one-entity cases). One was a build finding (axe `label-content-name-mismatch` on the selector trigger), fixed by frontend-133 in 3879b827 and shown green here.

## Red-first record (R11 security cases)

Each shown red on its fault, then green: uppercase hint accepted (`shell-data` and `page.server`), raw cookie spliced into `Location` (`page.server`, 6 cases), unchecked `?entity=` (`layout.server`, foreign and hostile), held-user gate removed (`layout.server`), member rows added to the cluster (`layout.server`, S14), `aria-label="No entity"` removed (`entity-selector.ssr`). S8 at `/` needs no new test (seceng-133, `security-conditions.md` § S8 evidence).

## Addendum: C1 and Addendum 4 rows (92a2862c)

- **C1 (S3 cookie text):** `apps/web/src/lib/shell/entity-hint.test.ts`, 4 cases: the exact string on `http:` and on `https:` (`; Secure` on https only), no Domain, no HttpOnly, Max-Age at most 400 days, one cookie holding the id only. Shown red once by dropping `; Secure` (the https case failed), then restored.
- **Addendum 4 rows**, in `entities.spec.ts` ("the owner of a 4-member entity", light and dark; seed is 4 members, so the chip is "+1" not "+2"): no `aria-label` on the trigger; an exact role-and-name match `Entity: Zulu Crowd. Switch entity`; no button name containing "+1"; the cluster's initials are text (`toHaveText`); `shell.spec.ts` axe with no rule disabled (passes).
- **Open:** the exact-name row is red at 92a2862c. Chromium computes the name as "Entity: Zulu Crowd . Switch entity" (a space before the period, from the sr-only spans). frontend-133 has it; the gate is rerun on their next sha.

## Final pass at f73c95dc

Machine quiet at start. The exact-name row is green (frontend-133's single sr-only sentence). Same commands as the table above, each exits 0:
full web e2e **203 passed, 543 s** (main @ 561b7f6c: 181 tests, 536 s; +7 s); eslint, `node scripts/layers/check.mjs`, `tests/layers` 575, `tests/ci` 935, typecheck and the `@poly/web` and `@poly/auth` tests (4 turbo tasks) all clean. Pre-fix reading at a7e978f9: 203 passed, 544 s.
