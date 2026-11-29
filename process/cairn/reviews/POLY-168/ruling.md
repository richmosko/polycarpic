# POLY-168 gate-1 ruling: password minimum 10 and the common-password list

Status: final (gate 1). Read against better-auth 1.7.18 `dist/` and seceng conditions P1–P22 @ ef9fcb7d. Each claim is read from code unless tagged `(unmeasured)`. P-numbers are seceng's; every one is met as written unless a line below says otherwise.

## R1 The seam: one wrapper on `ctx.password.hash`, keyed to the set paths (P7–P10)

- **R1.1** A BetterAuth plugin `commonPasswordCheck()` (id `common-password`) in `packages/auth/src/common-password.ts`. Its `init(ctx)` replaces `ctx.password.hash`. When the current endpoint path (`getCurrentAuthEndpointContext().path` from `@better-auth/core/context`, the getter `haveIBeenPwned` uses) is in `SET_PATHS`, the wrapper applies R2 and refuses or calls the original hash. Otherwise it calls the original hash untouched (P8).
- **R1.2 The checked set.** `SET_PATHS` is derived from `AUTH_ROUTES`: a new rule flag `setsPassword: true` on `/sign-up/email`, `/reset-password`, `/change-password` — P7's three, and the only routes that set a password over HTTP for us. **`/set-password`** exists in better-auth but is `createAuthEndpoint.serverOnly` (update-user.mjs:194); the router never mounts it, it is not in `AUTH_ROUTES` (404), and nothing in our source calls `auth.api.setPassword`. It is **not** in the checked set (P7 allows, does not require it). P7's required guard: `common-password.test.ts` scans `packages/**` and `apps/**` source (tests excluded) and fails on any `setPassword(` call while `SET_PATHS` lacks `/set-password`; whoever adds the call adds the path and a test through `auth.api.setPassword`.
- **R1.3 Why the hash, why keyed.** Every set path calls `password.hash(new)` after the library's length check and before any write (sign-up.mjs:214; password.mjs:160, before `consumeVerificationValue`; update-user.mjs:168, before `updateAccount` and session revocation) — P9 holds with no reordering. The timing hashes on sign-in.mjs:320/327 and utils/password.mjs:63 are on paths outside `SET_PATHS`, so P8 holds. sign-up.mjs:200 (existing address) is on `/sign-up/email`, so a listed password is refused alike for a new and an existing address (P10). A hash call outside any endpoint (test helpers seeding `PW`) has no path and passes.
- **R1.4 Why no path can miss it (P7).** (a) `AUTH_ROUTES` answers 404 to every unlisted path. (b) `route-policy-shape.test.ts` asserts the `setsPassword` set is exactly the three, and that every listed route whose library body schema has `password` or `newPassword` and which reaches a `password.hash` set site is flagged. (c) `common-password.test.ts` scans every `*.mjs` under better-auth's and @better-auth/passkey's `dist/` for `password.hash(` and requires a reviewed row in `common-password-sites.json`: `set` (route), `timing` (route) or `not-loaded` (admin, phone-number, email-otp, username). An unclassified site fails, and the `set` routes must equal `SET_PATHS`. A library bump that adds a set path is red until classified. (d) `options.test.ts` asserts the plugin is installed, before `cookieLifetime()` (still last), and that no other plugin replaces `password`.
- **R1.5** `@better-auth/core` becomes a direct exact pin `1.7.18` in `packages/auth/package.json`. `dist-enumeration.test.ts` gains it in the pin test and `common-password` in its plugin-id list.

## R2 The check, in order (P5, P6, P13, P15–P17)

1. `t = pw.trim()`. If `[...t].length < 10` (Unicode code points of the trimmed value as typed, before NFKC): 400 `PASSWORD_TOO_SHORT` (P6; meets NIST §3.1.1.2's code-point SHALL, so P20 is closed). The library's `minPasswordLength: 10` and `maxPasswordLength: 128` (UTF-16 units) stay underneath; the page's `minlength` is help, not the control.
2. `normalise(pw)` = `pw.normalize('NFKC').trim().toLowerCase()` — one exported function, used by the check and the generator (P5, P22.2). Whole-value set lookup; no substring.
3. On a hit: 400 `{ code: 'PASSWORD_TOO_COMMON', message: 'PASSWORD_TOO_COMMON' }` via `APIError.from`, without running scrypt (P16). One log event `auth.password_refused_common` with the path, through `AuthInput.log` (P17). Nothing password-derived in the error or the log.
4. Otherwise the original hash of the password as typed (P5: what is hashed does not change).
- `isCommonPassword(set, pw)` throws (500) if handed an empty or unloaded set (P13).
- The module imports `node:fs`, `node:crypto`, `node:url` and better-auth only; a unit test asserts the import list (P11).

## R3 The list: generation, shipping, loading (P1–P4, P12, P14)

- **R3.1 Files.** `packages/auth/data/common-passwords.txt` (generated, normalised, 10–128, deduplicated, sorted, LF); `packages/auth/data/SECLISTS-LICENSE` (the MIT text of P3, verbatim); `packages/auth/data/README.md` (source, commit, upstream SHA-256, licence, rule, count, output SHA-256). Generator `packages/auth/data/generate.ts`, run by hand with network: downloads P1 at the pinned commit, refuses on a SHA-256 mismatch, adds P4's context words, applies `normalise` from `common-password.ts`, writes the file. No fetch in `docker build`.
- **R3.2 Pins.** `common-password.ts` holds the output SHA-256 and count as constants; `common-password.test.ts` asserts the committed file against them. Seceng measured 117,572; the builder reports the generator's number with the context words in, and seceng checks it (P4).
- **R3.3 Image.** Build `COPY . .` and runtime `COPY --from=build /app /app` already carry `packages/auth/data/`; `.dockerignore` excludes nothing there. `infra/ci/image.sh check` gains three checks: the list and `SECLISTS-LICENSE` exist in the image; the image's node runs `commonPasswordList()` without a throw; a fixed list entry is absent from `/app/apps/web/build` (P14).
- **R3.4 Load.** `loadCommonPasswords(path)` reads once, sync, and throws `CommonPasswordListError` (fixed message, no entry text) on missing, unreadable, empty, digest mismatch, count mismatch, or an entry not equal to its own `normalise`. `commonPasswordList()` memoises it for the bundled path. `authOptions()` installs the plugin with `commonPasswordList()` — no new `AuthInput` field, no caller churn, no auth built without the list. Only `apps/auth` builds BetterAuth, so web, worker and migrate never load it (P14).
- **R3.5 Refuse start (P12).** `startAuthService` calls the loader right after `loadConfig`, before `configureAuthPool`, so a bad list refuses before any pool or listener. `deps.commonPasswordsPath` joins `deps.mailer` as a development-only argument (refused unless `APP_ENV=development`, the existing check). `auth check-config` becomes `runCheckConfig('auth') || checkCommonPasswordList()` (one `check-config:` stderr line, exit 1). The deployer already runs `auth check-config` for every app service before rollout (`deployer.py` `_apply`, `stack.APP_SERVICES`): no deployer change. `provision-check`: nothing (image content, not host state).

## R4 What the pages receive (ux-copy-handoff.md @ 61fccea3, P15)

- Three codes, each 400, chosen by `body.code` only: `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG` (the library's), `PASSWORD_TOO_COMMON` (ours; also R2.1's trimmed-short case answers `PASSWORD_TOO_SHORT`). The lines and the help line are constants in `apps/web/src/lib/auth/messages.ts`.
- Sign-up maps all three ahead of `SIGN_UP_FAILED`; reset maps all three. `PASSWORD_TOO_COMMON` clears the new-password field(s) and focuses the first; the length codes leave it as typed.
- No change-password dialog this loop (POLY-155, @ ee1e7cf0); `/change-password` gets 10 and the list, tested at the route.

## R5 Files

Source: `packages/auth/src/options.ts` (10; plugin), `packages/auth/src/common-password.ts`, `packages/auth/src/route-policy.ts` (`setsPassword`), `packages/auth/data/*` (R3.1), `packages/auth/package.json`, `pnpm-lock.yaml`, `apps/auth/src/main.ts`, `apps/web/src/lib/auth/messages.ts`, `apps/web/src/routes/sign-up/+page.svelte`, `apps/web/src/routes/sign-in/reset/+page.svelte`, `infra/ci/image.sh`.
Tests: `packages/auth/src/common-password.test.ts` + `common-password-sites.json` (R1.2 setPassword scan, R1.4c, R2, R3.2, R3.4 faults, P22.2 cases), `packages/auth/src/route-policy-shape.test.ts`, `options.test.ts`, `dist-enumeration.test.ts`; `apps/auth/src/common-password-start.test.ts` (P12: missing, empty, altered, short-count each refuse start before any pool and fail check-config; a production env refuses `deps.commonPasswordsPath`); `tests/db/provider-routes.test.ts` (P18 9/129 and 10/128; P22.2 5 emoji refused and 10 emoji accepted on all three paths; P9 state checks on all three paths; P10 twin; P8 known/unknown sign-in; P17 logger spy; P19 seeded listed password signs in); `apps/web/src/auth-pages-137.test.ts`; `apps/web/tests/e2e/providers.spec.ts`; `tests/ci/image-check-isolation.test.ts` if it pins image.sh's checks.
Docs: `docs/ARCH/index.html` (packages/auth row; architect). SECURITY and DESIGN already on the branch (c7e2f711, 61fccea3).

## R6 Sub-issue paths

`packages/auth/**`, `apps/auth/src/**`, `apps/web/src/lib/auth/messages.ts`, `apps/web/src/routes/sign-up/+page.svelte`, `apps/web/src/routes/sign-in/reset/+page.svelte`, `apps/web/src/auth-pages-137.test.ts`, `apps/web/tests/e2e/providers.spec.ts`, `tests/db/provider-routes.test.ts`, `infra/ci/image.sh`, `tests/ci/**`, `pnpm-lock.yaml`, `docs/ARCH/index.html`, each sub-issue's own file.

## Guards

- gitleaks on the generated file before its push; a finding goes to seceng (P4).
- P18's grep returns nothing over `apps`, `packages`, `tests`, `docs` after the build.
- Every refusal test asserts status, code and message and is shown red on its fault (P22.7).

## Addendum A1 — seceng S1 and S2 (security-review.md @ 4e38a131), adopted

- **A1.1 (S1, replaces R1.1's getter and R1.3's last sentence).** The wrapper reads the path with `tryGetCurrentAuthEndpointContext()` from `@better-auth/core/context`, not `getCurrentAuthEndpointContext()`, which throws outside an endpoint (`dist/context/endpoint-context.mjs` 33–36, read). No context → the original hash, untouched.
- **A1.2 (S1, extends R1.2's scan).** Because "no context" passes, nothing of ours may hash a new password outside an endpoint. The `common-password.test.ts` source scan over `packages/**` and `apps/**` (tests excluded) fails on any `password.hash(` or `hashPassword(` call, as well as on `setPassword(`. None exists today (`git grep` over non-test source, read); the seeding helpers live under `tests/` and are unaffected.
- **A1.3 (S2, replaces R1.3's sign-up.mjs:200 sentence).** That timing hash runs only when `shouldReturnGenericDuplicateResponse` holds (`requireEmailVerification` or `autoSignIn: false`, sign-up.mjs:155, read); `options.ts` sets neither. So an existing address answers `USER_ALREADY_EXISTS` before any hash, whatever the password. That answer needs a live invitation for the address, which our before-hook already requires; it does not depend on the password, so the list adds no new signal and P10 (amended) holds.
- **A1.4 (S2, replaces the P10 twin in R5's `tests/db/provider-routes.test.ts` line).** An existing address gets the same status and code with a listed password as with an unlisted one. A new address with a listed password gets 400 `PASSWORD_TOO_COMMON`, no user, and the invitation unclaimed.
- No seam, file or path changes; R6 stands.
