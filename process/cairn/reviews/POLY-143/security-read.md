# POLY-143b security read: test-only seams, the picomatch exemption, the test secrets

seceng, 2026-12-03, on `feature/poly-143-ci-test-time-follow-ups` at eb953958. Read-only: no test, container, browser, server or audit was run.
Sections 1 and 2 are requirements the architect designs to; section 3 is a recommendation and a risk question for the Principal; section 4 is a ruling on Q24.

The Principal's bar, applied throughout: **production must not be able to turn it on**, not merely have it off by default.

---

## 1. Mechanism (a): the browser suite and the five-a-minute sign-in limit

### 1.1 What the limit protects against

`packages/auth/src/options.ts` (`LIMITED`, `customRules`): 21 sign-in service paths allow **5 calls a minute per client address** (`window: 60, max: 5`, in memory). The address is the one `X-Forwarded-For` entry that Caddy writes (`header_up X-Forwarded-For {remote_host}`); anything else counts as one shared `unresolved` bucket (`handler.ts`, `web/client-ip.ts`). It slows down:

- **Password guessing and credential stuffing** on `/sign-in/email` (trying leaked email/password pairs).
- **Guessing a six-digit code**: TOTP, backup codes, emailed second-step and reset codes (`/two-factor/verify-*`, `/second-step/confirm-*`, `/reset-password`, `/magic-link/verify`). At 5 a minute, covering a million TOTP values takes years; with no limit, a fast client covers it in hours.
- **Mail bombing**: `/second-step/send-code`, `/request-password-reset`, `/sign-in/magic-link` send mail. No limit lets anyone flood a user's inbox and burn our mail sender's reputation and quota.
- **Sign-up spam** and **provider-callback abuse** (`/sign-up/email`, `/callback/*`, `/link-social`).

It is one layer: the second-step lock, the hash limiter (two password checks in flight per address) and the account lock bands sit behind it. Removing it does not open accounts by itself; it removes the brake that makes the other layers slow to exhaust.

### 1.2 What an attacker gains if production could switch it off, by where the switch lives

| Where the switch lives | Who can flip it | Verdict |
|---|---|---|
| A request header, cookie or query value | **Anyone on the internet** | **Refused.** Unlimited guessing for everyone. |
| A database row (a settings table) | Anyone with database write: a SQL-injection bug, a compromised web or auth process, a restored backup from a test box | **Refused.** Turns a data bug into an authentication bypass accelerator. |
| An environment variable or a config file read by the shipped service | Whoever edits the VPS compose file or `.env`: the operator, an operator mistake (a dev `.env` copied to the box), or anyone who gains a shell | **Refused.** One wrong line on the box silently lifts the limit, and nothing shows it from outside. |
| A value fixed at build time in the release image | Only someone who can change what CI builds | Acceptable in principle, but it puts a branch in the shipped code for nothing; not needed (see 1.3). |
| An argument only test code passes, refused outside `APP_ENV=development` | Only code running inside the process | **Accepted** (form B below), on the conditions in 1.4. Whoever can run code in the process already owns the sign-in service. |
| No change to the shipped code at all | Nobody | **Preferred** (form A or route 0). |

### 1.3 Routes in order of preference

**Route 0 — no seam: sign in once, reuse the session, where sign-in is only setup.** `serve.ts` already signs users in in-process (`e2eAuth(...).signIn`, its own instance and its own in-memory counter), so a session it mints costs the running service's limiter nothing. The 12 waiting tests (timing-rank.md §3) are mostly ones whose subject IS a sign-in (safe-next, held second step, re-auth, lock, passkey), so this probably removes only part of the waits. Requirement: qa classifies each of the 12 as "sign-in is the subject" (keeps the real UI sign-in) or "sign-in is setup" (takes a minted session), before any seam is built. A test whose title claims a sign-in behaviour must still drive that sign-in through the UI.

**Form A — more client addresses, in the test proxy only (preferred if route 0 is not enough).** In e2e the browser reaches the sign-in service through the Vite preview proxy (`apps/web/vite.config.ts`, `authProxy`), which plays Caddy: it overwrites `X-Forwarded-For` with the browser socket's address, so every test shares 127.0.0.1 and one bucket. The browser cannot choose its own source address, so the proxy needs a signal. Form A gives each test (or each worker) its own address there; the limiter stays real and unchanged at 5 a minute per address. Nothing in the release image changes. Conditions:
- A1. The signal is a header of its own name (for example `x-e2e-client-address`), never `X-Forwarded-For`. The proxy still overwrites any `X-Forwarded-For` the browser sent, and strips the e2e header before forwarding.
- A2. The proxy honours the value only if it is one IPv4 address inside 198.18.0.0/15 (reserved for test networks, never a real client); any other value falls back to the socket address.
- A3. The proxy honours it only when `serve.ts` started the preview (a variable `serve.ts` sets on the preview's environment). `vite dev` on a developer's machine does not honour it.
- A4. The release image never runs Vite: the final stage of `Dockerfile` copies only `apps/web/build`, and the image has no `vite` binary. A test pins this (the image test that lists the final stage, or a new assertion beside it).
- A5. `rate-limit.spec.ts` sends no e2e header: it keeps the one shared socket address and the real limit, as today.
- A6. Specs that read or forge the address (`providers.spec.ts`, `second-step-misc.spec.ts`, `viewer-gate.spec.ts` name 127.0.0.1 or `x-forwarded-for`) are read by qa and either send no e2e header or assert the new address.

**Form B — an argument only test code passes (accepted only if form A fails).** The precedent is `startAuthService(env, deps)` in `apps/auth/src/main.ts` (POLY-150 R4, POLY-168 R3.5): `deps.mailer` and `deps.commonPasswordsPath` are refused with `ConfigError` unless `APP_ENV` is development, the process wrapper `cli()` passes no `deps`, and a release image refuses `APP_ENV=development` (`packages/config/src/check.ts`, `POLY_IMAGE_REVISION`). The e2e service already starts through that path (`tests/db/helpers/auth-entry.ts`). Conditions:
- B1. A new member of the same `deps` object (for example `deps.rateLimitWindowSeconds`), not a new `AuthInput` field that `main.ts`'s own config could fill, and no env var, file, header or row names it.
- B2. It can only **shorten the window**, never raise `max`, never disable `rateLimit.enabled`, never change which paths are limited: allowed values are whole seconds 1 to 59; anything else (0, negative, non-integer, 60 or more, `Infinity`, a string) refuses the start with `ConfigError`.
- B3. Refused outside `APP_ENV=development` with the same `ConfigError` shape as `deps.mailer`, before any pool or listener.
- B4. `cli()` still calls `startAuthService(process.env)` with no second argument.
- B5. `support.ts`'s `REOPEN_MS` follows the shortened window, and `rate-limit.spec.ts` keeps the real 60 s window (it runs against the same service, so in form B the service must run with the real window for that project: two service starts, or the rate-limit project gets its own `serve.ts` run).

Refused in every form: raising `max`, turning `rateLimit.enabled` off, a reset endpoint, a memory-store reset hook reachable from a request, changing `LIMITED`, a trusted-proxy list, or any change to how `X-Forwarded-For` is read in `packages/auth`.

### 1.4 Tests that must be shown red on the fault (each asserts the code and the message, and each guard has a positive case)

Form A:
- A value outside 198.18.0.0/15 (for example `1.2.3.4`, `127.0.0.2`, two comma-separated entries) is ignored: the service records the socket address. Positive case: `198.18.0.5` is recorded. Red if the range check is removed.
- A browser-sent `X-Forwarded-For` is still overwritten when the e2e header is present. Red if the proxy passes the browser's value through.
- The e2e header never reaches the sign-in service (its request log or a stand-in shows no such header). Red if the strip is removed.
- Without the `serve.ts` variable the header is ignored. Positive case: with it, honoured.
- The release image has no `vite` binary and its entry runs no Vite.

Form B (in `apps/auth/src/seam.test.ts`, beside the existing R4 cases):
- `deps.rateLimitWindowSeconds` under `APP_ENV=staging` and `production` is refused: `ConfigError`, `problems` naming `deps.rateLimitWindowSeconds` and "accepted only when APP_ENV is development". Positive case: under development the service starts and the window is the given one.
- Each refused value (0, -1, 1.5, 60, `Infinity`, `'5'`) refuses with `ConfigError` naming the value fault. Positive case: 1 and 59 start.
- `cli()` passes no second argument (the existing source pin, extended).
- With the override, `max` is still 5: the 6th call in the window answers 429 with BetterAuth's body.
- No file under `apps/auth/src` or `packages/auth/src` (non-test) reads an env var or file for the window.

Both forms: `rate-limit.spec.ts` keeps its present assertions against the real 60 s window and the shared address, and `tests/db` limiter tests (`auth-client-ip`, `auth-route-policy`, `second-step-lock-band`, `step-up-reauth`, `auth-mail-flows`, `provider-routes`) keep the production configuration with no override.

### Not verified
- That route 0 removes any wait: I did not classify the 12 tests.
- That Chromium honours a per-test extra header on every request the sign-in pages send, including WebAuthn-driven fetches.
- That the final image's `/app` holds no `vite` binary or `node_modules/.bin/vite` (the `Dockerfile` comment says dev dependencies stay in the web stage; the final stage copies `/app` from the `build` stage, which I did not trace).
- That the e2e specs naming 127.0.0.1 depend on the address (I listed the files, not the assertions).
- Whether BetterAuth's in-memory limiter accepts a window under 60 s without other side effects.

---

## 2. Mechanism (b): the web server deadlines and the provider deadline

### 2.1 What each deadline protects against

`apps/web/src/ops/server.ts` `startWebServer`: `headersTimeout` 10 s, `requestTimeout` 30 s, `timeout` 60 s, `maxConnections` 512.
- **10 s headers / 30 s request**: a slow-loris client drips bytes to hold a connection open. With 512 connections the cap, a few hundred such clients would lock every real user out. The deadlines free each slot.
- **60 s socket inactivity**: a request whose handler hangs (a stuck database) or a client that stops reading. Same reach: held slots, then refusals for everyone.

`packages/auth/src/provider-deadline.ts` `PROVIDER_DEADLINE_MS` 10 s: a Google or GitHub call that never answers would hold the sign-in request and its database connection; enough of them empties the auth pool and stops all sign-ins.

### 2.2 What an attacker gains if production could change them

Shortening them in production only hurts us (slow real users cut off). The danger is the other direction: **`0` means "no timeout" to Node**, and a large value is nearly the same. Whoever could set them could turn off the slow-loris defence and the pool protection, and a single client could then hold all 512 slots or the whole auth pool. Same table as 1.2: header, row, env and config file are refused; the argument form is accepted.

### 2.3 Accepted form

- C1. An optional argument to the function the test already calls directly: `startWebServer({ ..., timeouts })` (the hung-handler test imports `startWebServer` in-process, not `main.ts`), and an optional deadline on the provider-deadline installer or `runWithDeadline` that only test helpers pass.
- C2. **Shorten only**: each value is a finite whole number of milliseconds, at least 100 and **at most the production value** (10 000, 30 000, 60 000; provider 10 000). Anything else throws a plain `Error` naming the field before the server listens or the wrapper installs. Zero and `Infinity` are therefore refused.
- C3. `apps/web/src/main.ts` calls `startWebServer` with no `timeouts` (today: `{ publicOrigin, handler, log }`), and `apps/auth/src/main.ts` / `createAuth` pass no provider deadline. Source pins, as the `cli()` pin does.
- C4. No env var, config key, file or header carries either value.
- C5. The production numbers stay proven: with no argument, a test reads `server.headersTimeout === 10_000`, `requestTimeout === 30_000`, `timeout === 60_000`, `maxConnections === 512`, and `PROVIDER_DEADLINE_MS === 10_000` is what `runWithDeadline` uses. The driven test (sockets really closed) runs with the short values, which proves Node enforces each timer; the read test proves the shipped values.

A fake clock is not a simpler route: Node's HTTP timers and `AbortSignal.timeout` run on internal timers that Vitest's fake timers do not drive. If the architect finds a clock that does, the same C2 to C4 apply to it.

Optional stronger option (cost: one real 60 s run per occasion, not per PR): keep one driven run at the real values on the push to `main` or the deploy check. I do not require it; C5 is sufficient for me because the value Node is given is read, and the mechanism is driven.

### 2.4 Tests red on the fault
- Each of 0, -1, 99, `Infinity`, 10 001 / 30 001 / 60 001 (and 10 001 for the provider) throws, the message naming the field. Positive case: 100 and the production value each start.
- `apps/web/src/main.ts` passes no `timeouts`: red if a `timeouts` key appears in its `startWebServer` call. Same for the provider deadline in `apps/auth/src/main.ts`.
- The read test of C5: red if any production number changes.
- The driven test with short values: slow headers, slow body and hung handler each closed within their short window (lower and upper bound asserted, as today).
- The provider matrix in `provider-deadline.test.ts`: each hung flow answers `timeout` within the short deadline, writes nothing and returns the pool connection; the outside-call case still proves the wrapper signals only callback fetches.

### Not verified
- That Node's `headersTimeout`/`requestTimeout` honour values near 100 ms given `connectionsCheckingInterval: 1000` (the check runs once a second, so the short values may need to be 2 to 3 s; the architect measures).
- Which function installs the provider deadline from the test helpers (`boot()`, `providerAuth()`); I read `provider-deadline.ts` only to its first 31 lines.
- Whether other tests rely on `PROVIDER_DEADLINE_MS` being exported as a constant.

---

## 3. The picomatch exemption (GHSA-fc5q-39xc-vjpf)

**Facts (fetched 2026-12-03 from the GitHub advisory page, OSV and the npm registry; nothing of ours was sent):**
- No fixed release: picomatch `latest` is still 4.0.7, which the advisory lists as last affected; patched versions "None".
- **The advisory was withdrawn on 2026-11-18**: OSV `withdrawn: 2026-11-18T15:38:56Z`; the GitHub page says "This advisory has been withdrawn because it is not a security issue." Our exemption was written on 2026-11-17, the day before.
- Our lockfile resolves picomatch 4.0.7 in dev and CI tools only (process/DECISIONS.md 2026-11-17; `tests/ci/audit-exemption.test.ts` holds the production install free of it).

**Recommendation: remove the entry. This is the stronger option, not a risk acceptance.** A withdrawn advisory is normally dropped from the registry's audit data, so `pnpm audit --audit-level high` should pass without the ignore. The change: delete the `auditConfig` block and its comment from `pnpm-workspace.yaml`; change `tests/ci/audit-exemption.test.ts` so it asserts **no** `ignoreGhsas` at all (red if any advisory is ignored without a new review) and drops the date test; keep or drop its production-install check (keeping it costs nothing). Then CI's audit step is the proof.

**If the audit still reports it after removal** (a registry or pnpm cache that keeps withdrawn advisories): moving the date is then a risk acceptance and belongs to the Principal. The mechanism: a crafted glob pattern makes picomatch's regular expression take exponential time, freezing the Node process that evaluates it. The reach: picomatch runs only in our build, lint and test tools, on patterns written in our own config files; an attacker must first get a pattern into our repository, and the worst result is a hung CI job (which the job timeout ends). The upstream maintainers and GitHub now say it is not a security issue. Stronger option and its cost: none left to take: there is no fixed version to move to, and removing picomatch means removing the tools that pull it in.

I changed nothing in `pnpm-workspace.yaml` or the test.

### Not verified
- That `pnpm audit` no longer reports the withdrawn advisory: I did not run the audit (it sends our dependency list to the registry).
- That 4.0.7 is the newest version by publish date (the registry page was truncated before the `time` field; `latest` was read directly).

---

## 4. Q24: literal dummy secrets in tests and `.gitleaksignore`

**Ruling: a generated value is acceptable and preferred.** Use `randomBytes(32).toString('hex')` from `node:crypto` (not `Math.random`), generated once per run, held in one variable where a file holds the same value used elsewhere (`apps/web/tests/e2e/serve.ts` uses it twice: the secret file at line 40 and `e2eAuth(...)` at line 54; both must take the same variable). In `tests/db/auth-service-main.test.ts` the value is also the needle for "no log line or error holds the secret" (lines 78, 90): a random value makes those assertions stronger, since nothing else can contain it by chance.

**The existing fingerprint stays.** `.gitleaksignore`'s entry `353956958f…:tests/db/second-step-screens.test.ts:generic-api-key:288` names a commit that is already in history; replacing the line adds a new commit and leaves the old one where it is, so any scan that walks that commit still needs the entry. Removing a line is never flagged. The new lines hold no literal, so no new fingerprint is needed, and none should be added. Its comment stays true as written.

Scope: the same literal style is in nine files (`tests/image/dockerfile.test.ts`, `tests/image/apt-and-pm.test.ts`, `tests/db/operator-invite.test.ts`, `tests/db/helpers/auth.ts`, `apps/auth/src/common-password-start.test.ts`, `apps/auth/src/seam.test.ts` besides the three named). Changing them all is fine by me but not required: a literal that is not on a changed line is not scanned by the PR-range job. Any literal on a line this loop touches should be replaced, not fingerprinted.

### Not verified
- That `AUTH_SECRET_FILE` validation accepts any 64-hex-character value (I did not read its length or character rule in `packages/config`).
- Whether any CI job scans full history rather than the PR range (`ci.yml` line 249 scans `${BASE}..HEAD`; I did not read the other gitleaks invocations).
- That none of the nine files compares the secret to a fixed expected string (for example a hash pinned from the literal).
