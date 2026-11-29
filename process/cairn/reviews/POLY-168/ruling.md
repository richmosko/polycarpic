# POLY-168 gate-1 ruling: password minimum 10 and the common-password list

Status: DRAFT — seceng's conditions not yet folded (C-slots below).
Read against better-auth 1.7.18 `dist/` and the feature branch tip. Every claim below is read from code unless tagged `(unmeasured)`.

## R1 The seam: one wrapper on `ctx.password.hash`, gated by a closed set of routes

- **R1.1** A new BetterAuth plugin `commonPasswordCheck()` (id `common-password`) in `packages/auth/src/common-password.ts`. Its `init(ctx)` replaces `ctx.password.hash` with a wrapper: when the current endpoint path (`getCurrentAuthEndpointContext().path`, from `@better-auth/core/context`, the getter the library's own `haveIBeenPwned` uses) is in `SET_PATHS`, it refuses a listed password (R4) and otherwise calls the original hash. No outside call.
- **R1.2** `SET_PATHS` = `/sign-up/email`, `/reset-password`, `/change-password`, `/set-password`. The first three are the only HTTP set paths our allowlist (`AUTH_ROUTES`) leaves open; `/set-password` is server-only, unlisted and never called by our code today, and is included so a future server call is checked.
- **R1.3 Why the hash and why a path filter.** Every route that writes a password calls `ctx.context.password.hash(new)` before the write (sign-up.mjs:214, password.mjs:160 reset, update-user.mjs:168 change, :208 set), after the library's length check, so the list sees only a 10–128 candidate. But `hash` is also called as a timing dummy on paths that set nothing: sign-in.mjs:320/327 (unknown user, no password), utils/password.mjs:63 (two-factor `checkPassword`), sign-up.mjs:200 (existing address). An unfiltered wrapper would answer "too common" on sign-in for an unknown address only: an enumeration oracle. sign-up.mjs:200 is on `/sign-up/email`, so a listed password is refused alike for a new and an existing address. Hash calls outside an endpoint (test helpers seeding `PW`) have no path and pass.
- **R1.4 Why no path can miss it.** (a) `AUTH_ROUTES` already answers 404 to every unlisted path, so the HTTP surface is closed. (b) `common-password.test.ts` scans every `*.mjs` under better-auth's and @better-auth/passkey's `dist/` for `password.hash(` and requires a reviewed row in `common-password-sites.json` for each site: `set` (with its route), `timing` (with its route) or `not-loaded` (plugin we do not install: admin, phone-number, email-otp, username). An unclassified site fails; the union of `set` routes must equal `SET_PATHS`. A library bump that adds a set path goes red until it is classified. (c) `options.test.ts` asserts the plugin is installed, before `cookieLifetime()` (which stays last), and that no other plugin replaces `password`.
- **R1.5 Order on each path (read from dist).** Sign-up: the invitation is claimed in our `hooks.before` inside the sign-up transaction; the list refusal at the hash rolls it back, so no user and the invitation unclaimed. Reset: the token is checked first and consumed only after the hash, so a refusal leaves the token unspent and the page can retry. Change: the new password is hashed before the current one is verified; the refusal reveals only list membership, which is public.
- **R1.6** `@better-auth/core` becomes a direct exact pin `1.7.18` in `packages/auth/package.json` (pnpm strict resolution). The pin test in `dist-enumeration.test.ts` gains it; its plugin-id list gains `common-password`.

## R2 Module boundary

- `packages/auth/src/common-password.ts` (layer 1 Identity, inside `@poly/auth`; no new package, no new import edge in `layers.json`). Exports: `commonPasswordCheck()`, `loadCommonPasswords(path?)`, `commonPasswordList()` (memoised loader of the bundled file), `isCommonPassword(list, pw)`, `SET_PATHS`, `PASSWORD_TOO_COMMON`.
- `packages/auth/src/common-password.test.ts` runs alone with no database: loader faults (R3.3), matching (C-slot), the dist scan (R1.4b).
- `authOptions()` takes no new input: it installs `commonPasswordCheck()` with `commonPasswordList()`. No caller changes; nothing can build auth without the list.

## R3 The list file: where, how it ships, how it loads

- **R3.1** `packages/auth/data/common-passwords.txt`, one entry per line, UTF-8, LF, no blank lines, stored already in the matched form (C-slot). Provenance beside it in `packages/auth/data/common-passwords.md`: source, licence, filter, count, SHA-256 (C-slot).
- **R3.2 Image.** The build stage `COPY . .` and the runtime `COPY --from=build /app /app` already carry it; `.dockerignore` excludes nothing under `packages/auth/data/`. `infra/ci/image.sh check` gains one probe: run the image's node on `commonPasswordList()` and fail on a throw, so CI shows the list in the built image.
- **R3.3 Load and refuse.** `common-password.ts` holds the file's SHA-256 and entry count as constants. The loader reads the file once (sync), and throws `CommonPasswordListError` (fixed message, no entry text) when the file is missing, unreadable, empty, its digest or count differs, or an entry is not in matched form. A corrupt or truncated file is therefore a digest refusal; no fault passes every password.
- **R3.4 Start.** `startAuthService` calls `commonPasswordList()` right after `loadConfig`, before `configureAuthPool`, so a bad image refuses before any pool exists; `cli()` already logs `auth.refused` and exits 1. `auth check-config` becomes `runCheckConfig('auth') || checkCommonPasswordList()` (one `check-config:` stderr line, exit 1). The deployer already runs `auth check-config` for every app service before rollout (`deployer.py` `_apply`, `stack.APP_SERVICES`), so a broken image is refused at deploy with no deployer change. `provision-check` needs nothing: the list is image content, not host state. web and worker never load it (only `apps/auth` builds BetterAuth).

## R4 What the pages receive

- 400, body `{ code: 'PASSWORD_TOO_COMMON', message: 'PASSWORD_TOO_COMMON' }` (`APIError.from('BAD_REQUEST', …)`), on all four set paths; no entry text, no count. A 9-character password still gets `PASSWORD_TOO_SHORT` (the library checks length first).
- The pages pick the line by `body.code` only, never from `message` (ux-copy-handoff.md @ 61fccea3, strings character for character). Three codes, each 400: `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG` (the library's), `PASSWORD_TOO_COMMON` (ours). The three lines and the help line are constants in `apps/web/src/lib/auth/messages.ts`.
- Sign-up maps all three ahead of `SIGN_UP_FAILED` (today only 429 and `invitation_required`); reset maps all three. A `PASSWORD_TOO_COMMON` clears the new-password field(s) and focuses the first; too short and too long leave it as typed (handoff behaviour section).
- The Settings change-password dialog is not built in this loop (POLY-155, recorded on POLY-168 @ ee1e7cf0). `/change-password` still gets 10 and the list, tested at the route.

## R5 Files for 12 → 10 and the refusal

Source: `packages/auth/src/options.ts` (10, plugin), `packages/auth/src/common-password.ts` (new), `packages/auth/data/common-passwords.{txt,md}` (new), `packages/auth/package.json`, `pnpm-lock.yaml`, `apps/auth/src/main.ts`, `apps/web/src/lib/auth/messages.ts`, `apps/web/src/routes/sign-up/+page.svelte` (placeholder, `minlength={10}`, branch), `apps/web/src/routes/sign-in/reset/+page.svelte` (line, branch), `infra/ci/image.sh`.
Tests: `packages/auth/src/common-password.test.ts` + `common-password-sites.json` (new), `packages/auth/src/options.test.ts`, `packages/auth/src/dist-enumeration.test.ts`, `tests/db/provider-routes.test.ts` (O17 block → 10: 9/129 refused, 10/128 accepted; plus a listed password refused on sign-up, reset, change with the R1.5 state checks, the existing-address sign-up twin, sign-in with a listed password on an unknown address still `INVALID_EMAIL_OR_PASSWORD`), `apps/web/src/auth-pages-137.test.ts` (row 17 → 10, the new code), `apps/web/tests/e2e/providers.spec.ts:156-160`, `apps/auth/src/common-password-start.test.ts` (new, no database: with the loader mocked to throw, `startAuthService` rejects before `configureAuthPool` is called, and `check-config` exits 1; the loader path is a test argument only, never an env switch), `tests/ci/image-check-isolation.test.ts` if it pins image.sh's checks.
Docs: `docs/ARCH/index.html` (packages/auth row: 10 to 128 and the list; architect), SECURITY C-02 (seceng), DESIGN (ux-designer).

## R6 Sub-issue paths

`packages/auth/**`, `apps/auth/src/**`, `docs/ARCH/index.html`, `apps/web/src/lib/auth/messages.ts`, `apps/web/src/routes/sign-up/+page.svelte`, `apps/web/src/routes/sign-in/reset/+page.svelte`, `apps/web/src/auth-pages-137.test.ts`, `apps/web/tests/e2e/providers.spec.ts`, `tests/db/provider-routes.test.ts`, `infra/ci/image.sh`, `tests/ci/**`, `package.json`, `pnpm-lock.yaml`, each sub-issue's own file.

## Guards for the build

- The list file is run through gitleaks locally before its commit (the guard job scans every commit) `(unmeasured)`.
- Existing passwords are untouched: sign-in never consults the list (R1.3 filter); the "shorter than 12 still signs in" test becomes "shorter than 10 and listed still signs in".

## Seceng conditions folded

C-slots: source, size, licence, matching rule, refusal limits — pending `seceng-conditions.md` on origin.
