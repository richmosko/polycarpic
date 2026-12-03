# POLY-143b security read: test-only seams, the picomatch exemption, the test secrets

seceng, 2026-12-03, on `feature/poly-143-ci-test-time-follow-ups` at eb953958. Read-only: no test, container, browser, server or audit was run.
Section 1 is the requirements the architect designs to; section 2 is a note for a later loop; section 3 is a recommendation and a risk question for the Principal; section 4 is a ruling on Q24.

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
- A4. The release image never runs Vite. Today: `vite` is a `devDependencies` entry of `apps/web/package.json`; the `build` stage that supplies the final image's `/app` runs `pnpm install --frozen-lockfile --prod`; the `web` stage that holds Vite contributes only `apps/web/build`; the entry is `/app/bin/polycarpic`. A test pins this (the image test that lists the final stage, or a new assertion beside it: `vite` stays out of the production install).
- A5. `rate-limit.spec.ts` sends no e2e header: it keeps the one shared socket address and the real limit, as today.
- A6. The forged-address spec (`second-step-misc.spec.ts`, "a real sign-in that carries a forged x-forwarded-for is recorded with the loopback address") keeps its present form: a request context with no e2e header, the recorded address loopback, never the forged one, and the bare service still 503. `providers.spec.ts` and `viewer-gate.spec.ts` name 127.0.0.1 only for host mapping and their own health probe (read); qa confirms they assert no recorded address.
- A7. The address is per test, not per worker: a worker running several sign-in tests in one minute would otherwise refill one bucket. A test that itself makes more than 5 limited calls still waits, through `slot()` keyed by its own address.
- A8. `slot()`'s ledger keys by address and path once addresses differ; `quiet()` and `rate-limit.spec.ts` keep the shared-address key.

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
- A browser-sent `X-Forwarded-For` is still overwritten when the e2e header is present: a sign-in carrying both a forged `X-Forwarded-For` and `x-e2e-client-address: 198.18.0.7` is recorded in `app.sign_in_record` as 198.18.0.7, never the forged value. Red if the proxy passes the browser's value through or appends to it.
- Six limited calls from one e2e address in a minute: the 6th answers 429; a call from a second e2e address in the same minute answers normally. Red if the limiter was changed rather than the address (proves the limit is untouched).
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
- That a built image really holds no `vite` (read from `Dockerfile` and `package.json`; no image was built or listed).
- Every assertion in `providers.spec.ts` and `viewer-gate.spec.ts` (I read the lines naming the address, not the whole files).
- Whether BetterAuth's in-memory limiter accepts a window under 60 s without other side effects.

---

## 2. Mechanism (b): the web server and provider deadlines — not built in this loop

The hung-handler test moves to the parallel group with the real deadlines, and no test-only deadline is built here, for `web-server-limits` or `provider-deadline`. What the deadlines protect: the 10 s headers / 30 s request / 60 s inactivity limits in `apps/web/src/ops/server.ts` stop slow or stuck connections from holding all 512 slots and locking real users out; the 10 s provider deadline (`packages/auth/src/provider-deadline.ts`) stops a silent Google or GitHub call from holding sign-in requests and emptying the auth database pool. If a later loop asks for a test-configurable deadline, it needs: an optional argument to the function the test calls directly (never an env var, config key, file, header or row); **shorten-only** values, finite, whole milliseconds, at most the production value, with 0 and `Infinity` refused (to Node, 0 means no timeout at all, which is the real danger); a source pin that `apps/web/src/main.ts` and `apps/auth/src/main.ts` pass no such argument; a read test that the shipped values are 10 000 / 30 000 / 60 000 / 512 and 10 000; and red-on-fault cases for each refused value with a positive case at the bound. A fake clock is not a shortcut: Node's HTTP timers and `AbortSignal.timeout` do not follow Vitest's fake timers.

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
- How BetterAuth itself treats a 64-hex-character secret (`packages/config/src/registry.ts` gives `AUTH_SECRET_FILE` shape `line` only, which hex satisfies; BetterAuth's own length check not read).
- Whether any CI job scans full history rather than the PR range (`ci.yml` line 249 scans `${BASE}..HEAD`; I did not read the other gitleaks invocations).
- That none of the nine files compares the secret to a fixed expected string (for example a hash pinned from the literal).

---

## Ruling review at fd439baa

Read `ruling.md` items 1, 2 and 5 and the picomatch removal against §1 to §4 above. **Agree with items 1, 2 and 5, on the numbered conditions below.** Each condition is a rule for the builder; none reopens the form.

### Item 2: form A

**Can production enable it? No, and F9 plus F10 are enough, with conditions 1 to 3.** The facts behind that:
- The preview proxy needs Vite to run, and Vite is a dev dependency. The release image's `/app` comes from a `pnpm install --prod` stage, and its entry is `/app/bin/polycarpic`, never Vite (A4, F6).
- The e2e module lives under `apps/web/tests/`, and `.dockerignore` already excludes `apps/web/tests` and `tests`. So the module never enters the build context, and no stage of the image can hold it.
- `apps/web/vite.config.ts` itself does enter the context and sits in `/app` as an inert file, since nothing in the image runs it.
- F9 proves the variable cannot change the shipped web bundle (no `define`, no plugin). F10 proves nothing of the e2e path reached the image.

Conditions:
1. **`vite.config.ts` names neither the header nor the address range.** It holds only the variable's name and the dynamic import of the e2e module; the header name, the 198.18.0.0/15 check and the overwrite logic live in the module. Otherwise F10 is red from the start, because the config file ships as text. Test: F10 itself, run against the first build commit.
2. **F10 also asserts that `/app/apps/web/tests` does not exist** in the image, so the `.dockerignore` line is pinned by a test, not left to a comment. Red if: the line `apps/web/tests` is removed from `.dockerignore`.
3. **F10's `198.18.` search is scoped to our own code:** `/app/apps`, `/app/packages` and `/app/bin`, not the third-party packages under `node_modules`. Address-range libraries carry the reserved ranges and would make the check red for a reason that is not ours. The header-name search stays over the whole of `/app`. If the builder wants `node_modules` in the `198.18.` search, an allowlist names exact files and seceng reviews each one; no directory is excluded.

**Can `vite preview` reach the variant without `serve.ts`? Yes, and I accept that.** Anyone who runs `vite preview` with the variable set gets it: in practice, a developer on their own machine. The reach is that a client of that preview can pick a 198.18 address in front of the sign-in service the proxy targets. The target is fixed at `http://127.0.0.1:<AUTH_PUBLIC_PORT>`: a loopback service on the same machine, never a remote or production one.
4. **The proxy target stays loopback.** The e2e variant uses the same `target` as `authProxy` and adds no way to set the host. Red if: the variant's target is built from a variable other than the port.
5. **The variable's name says what it is** (for example `POLY_E2E_CLIENT_ADDRESS_HEADER=1`), so that nobody sets it for another reason. Only the exact value `1` turns it on; any other value is off. F5 includes a case with the variable set to another value.

The rest of item 2 matches A1 to A8: R3.5 keeps one address, F2 to F4 and F7 hold the property, and S1/S2 hold the real limit. `apps/web/vite.config.ts` sits on the `deploy` key, so this loop takes the full gate. No further conditions.

### Item 1: the pre-PR check

It runs CI's checks earlier and changes nothing CI runs. gitleaks stays in the `guard` job, unchanged, over the PR range, and the PR run is still the merge check. So nothing here weakens gitleaks.
6. **No change to the `guard` job's gitleaks step, the gitleaks pin or `.gitleaksignore` in this loop.** In `SKIP`, the gitleaks entry's reason reads "CI runs it over the PR range". Test: P1's plan lists the gitleaks step as skip with that reason.
7. **A step whose `env:` or `run:` holds `${{ secrets.* }}` or `${{ github.token }}` is refused (exit 2), never filled in from the local environment.** The ruling's general `${{ }}` refusal covers this; this condition makes it a named case in P3.

D1's dispatch `base` affects dispatch runs only.
8. **A `base` that is not an ancestor of `HEAD` exits 1**, like a malformed one. The `pull_request` path never reads the dispatch input. Red if: a fixture dispatch with `base` equal to an unrelated commit gives `run=false`.

### Item 5: the lighter gate

Can a loop that touches auth, a migration, deploy or workflow files be classed light? **Not one under the listed paths.** Each of `packages/auth/`, `apps/auth/`, `packages/db/migrations/`, `packages/db/sql/`, the `deploy` key, the `ci` key and the cairn pattern gives `gate=full`.

But security-relevant code also lives outside them, and today it would be classed light:
- the configuration loader that refuses development mode in a release image and reads the secret files (`packages/config/`);
- the database roles, pools and startup checks (`packages/db/src/`);
- web's security gate (`apps/web/src/hooks.server.ts`) and its server-side limiter (`apps/web/src/lib/server/`);
- the secret scanner's ignore list (`.gitleaksignore`);
- dependency changes (`pnpm-workspace.yaml`, `pnpm-lock.yaml`, any `package.json`).

A light loop still gets a full CI dispatch run and the PR run, so CI coverage does not shrink. What it loses is the local container runs before the PR, which is where a security regression is cheapest to find.
9. **Add those paths to the full set**: `packages/config/`, `packages/db/src/`, `apps/web/src/hooks.server.ts`, `apps/web/src/lib/server/`, `.gitleaksignore`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `**/package.json`. One case each in `tests/ci/changes.test.ts`, each shown red by deleting its rule.
10. **The gate class decides tests only, never whether seceng reviews.** The WORKFLOW text adds one clause: "The gate class does not decide the security review: a diff touching auth, data flow, secrets or a third-party integration gets seceng's review whatever its class."

### Picomatch removal (devops-143 builds it; I review the sha)
11. **Delete the `auditConfig` block and its comment from `pnpm-workspace.yaml`.** `tests/ci/audit-exemption.test.ts` then asserts that `auditConfig` has no `ignoreGhsas` (red if any advisory is added back without a review), and its date test goes. The production-install check may stay. The proof is CI's `pnpm audit --audit-level high` step, green on the PR. If that step reports GHSA-fc5q-39xc-vjpf after the removal, the change stops and returns to the lead (§3: moving the date is then the Principal's risk acceptance). The removal also gets a `process/DECISIONS.md` entry, closing the 2026-11-17 one; the lead writes it.

### Not verified
- That `vite build` output is byte-stable across two runs with no change. If it is not, F9's sha comparison goes red for a reason that is not the variable. The builder shows two runs without the variable match before trusting F9.
- That no file under `/app/apps`, `/app/packages` or `/app/bin` already contains `198.18.`. I did not scan a built image.
- That `changes.mjs`'s `deploy` key covers `Dockerfile` and `.dockerignore`. I read lines 84 to 97 only in part.
- The other `ruling.md` items (3, 4, D1 beyond the `base` input, D2). They were read but not reviewed for security, except as noted above.

---

## Build review: D25 at da19b1ef

**Accept.** The commit meets condition 11:
- The `auditConfig` block and its comment are gone from `pnpm-workspace.yaml`; nothing else in the file changed.
- `tests/ci/audit-exemption.test.ts` now fails if any `auditConfig` comes back, including `ignoreCves` or any other key, because it asserts the block is undefined, not just the GHSA list.
- The date tests and `AUDIT_EXEMPTION_TODAY` are gone. The commit message records the red run against the old file.

Added beyond condition 11, and accepted:
- a second ignore list in root `package.json` (`pnpm.auditConfig`) is refused;
- the CI audit step is pinned to exactly `pnpm audit --audit-level high`, so no `--ignore` flag or level change can slip in, and the guard step runs under the same `if:`.

The production-install and bundle picomatch refusals stay. They cost nothing, and they keep the image free of it if the advisory is ever reinstated.

Findings (none blocks the commit):
1. `docs/SECURITY/index.html` (Supply chain) said picomatch is refused "because the audit ignores its advisory". That is no longer true. Fixed in this commit: the sentence now says only that picomatch is refused by name.
2. `docs/INFRA/index.html` §5 (the web-stage item) has the same stale parenthetical: "the audit exemption is true only while the bundle lacks it". devops-engineer owns that doc and should drop the parenthetical.
3. `tests/ci/audit-exemption.test.ts`: the first `describe` title ("the audit exemption") and the second `describe`'s header comment ("the exemption above is argued on the production install") describe an exemption that no longer exists. Wording only; rename when the file is next touched.

The proof is still CI's audit step, green on this branch. If it reports GHSA-fc5q-39xc-vjpf, condition 11's stop applies.

### Not verified
- That CI's `pnpm audit` passes without the exemption. I did not run it, and no CI run on da19b1ef was read.

---

## Build review: 143e at 2f51db95

**Accept.** Read against A1 to A8 and conditions 1, 4 and 5.
- **A1, A2 (the address).** `e2eClientAddress` accepts only a string: one dotted quad, no leading zeros, inside 198.18.0.0/15.
  - The arithmetic is signed 32-bit, but both sides are signed alike and the difference is taken in floating point, so only the /15 lands in `[0, 2^17)`.
  - An array, or a duplicated header (Node joins duplicates as `a, b`), is refused.
  - `x-forwarded-for` is always set, from the valid header or else from the socket. The e2e header is always removed.
- **A3, condition 5 (switching it on).** Honoured only when the variable is exactly `"1"`. `serve.ts` passes it to the `vite preview` spawn alone, not to its own environment, the build or the provider stacks. `vite dev` keeps `authProxy`.
- **A4, condition 1.** `vite.config.ts` holds only the variable's name and the dynamic import. The header name and the range live in `tests/e2e/client-address.ts`.
- **Condition 4 (loopback).** `e2eAuthProxy(authTarget)` takes the same `http://127.0.0.1:<AUTH_PUBLIC_PORT>` as `authProxy` and has no host of its own.
- **A5.** `rate-limit.spec.ts` is untouched: Playwright's own `test`, the shared address, and `quiet()` on the shared ledger key.
- **A6.** See (b).
- **A7.** One address per test, held for the whole test, with R3.5 the single entry in `EXPECTED_WAITS`.
- **A8.** The ledger is keyed `address|path`. `quiet()` and `noteCall()` use the shared key.

**(a) The top-level `await import` when the variable is `"1"`: it stands.**
- A `vite build` with the variable set loads the module into the config process only. The module shapes `preview.proxy`, which takes no part in a build, and F9 proves the output is the same.
- In the image build, `apps/web/tests` is not in the context, so the import throws and the build fails. It cannot quietly carry the variant.
- Gating on `isPreview` (Vite's `defineConfig(({ isPreview }) => …)`) would be tighter but buys no reach against production. Not required.

**(b) The patched `browser.newContext`: 7b still sends no e2e header.**
- 7b's request goes through `request.newContext` (Playwright's API request context, imported as `pwRequest`), which the patch does not touch. Its only headers are `origin` and the forged `x-forwarded-for`.
- It takes its slot with `SHARED`, so its recorded address is still loopback, as A6 requires.
- The patch is restored in `finally`, and tests in one worker run one at a time, so it cannot leak into the next test.

**(c) The provider specs on the shared address: accepted.**
- Their stack runs its own `vite preview` without the variable, behind a TLS proxy, so their recorded address is that proxy's socket. `slot(…, SHARED)` matches what the service sees.
- They import `test` from `support.ts` only so that F8's rule holds.

Findings (none blocks):
1. In the provider stack the browser still sends `x-e2e-client-address`, and the plain `authProxy` forwards it to that stack's sign-in service unstripped. The service ignores unknown headers, and nothing is recorded from it, so the reach is nil. F4 ("the header never reaches the service") is proven on the main stack only. Recorded, not to fix.
2. `addressFor` gives each worker 4096 addresses before it runs into the next worker's range. A leg runs about 130 tests, so this is far off. If a worker ever runs more than 4096 tests, two tests could share an address and wait, which costs time, not security.

### Not verified
- That http-proxy's `proxyReq` `removeHeader` takes effect before the request leaves. F4 on the main stack is the proof, and I have not seen that run.
- The other 12 spec diffs, beyond the `test` import and the `slot` signature.

---

## Build review: 143d at 7d4c85e3

**Accept, with one finding to fix before the verdict (1) and two test pins (2).**

### C21: the token step now runs `infra/ci/cairn-changes.sh`

**What the token is.** The job's `github.token`: `contents: read` and `actions: read` on this repository, expiring with the job.

**Where it is.** It sits in the environment of the whole step, so every process the script starts inherits it: `git`, `grep`, `tr` and `node infra/ci/anchor.mjs`. That holds on every path, including a dispatch. build-notes.md's "a dispatch never reaches the token" is true of `anchor.mjs` (called only for `pull_request` with `ANCHOR=1`), but not of the token itself.

**What is new: nothing an attacker could not already reach.**
- Before, the step's code was inline in `ci.yml`; now it is a script file. Both come from the same checked-out commit, so whoever can change one can change the other, and the token's reach is the same.
- `inputs.base` reaches the script only as an environment variable, never as `${{ }}` in the `run:` body, so it cannot inject shell.
- Inside the script it is used only for the emptiness test and the error message. It must then pass `^[0-9a-f]{40}$` before the first `git` command, and after that it appears only quoted.
- Only someone with write access can dispatch, and they can already push code.

So C21's change is acceptable. But the test pins only the caller's name, and the safety rests on three facts it does not hold:

2. **Pin these in `tests/ci` (ci-workflow or cairn-changes), each shown red:**
   - (a) The token step's `run:` is exactly `bash infra/ci/cairn-changes.sh`, with no `${{` in it. Red if: `${{ inputs.base }}` is interpolated into the body.
   - (b) `cairn-changes.sh` names `GH_TOKEN` nowhere and runs no network client (`curl`, `wget`, `gh`, `nc`). Its only `node` call is `node infra/ci/anchor.mjs`. Red if: a `curl` line is added.
   - (c) In the script, the 40-hex check and the ancestor check both come before the first `git diff` that uses `$BASE`. Red if: the regex check is moved below the diff.

### C19: one `merge-base --is-ancestor "$BASE" HEAD`: accepted

It is condition 8's base check, not a second anchor rule. It validates the base and never decides ledger-only. The anchor lookup is still only in `anchor.mjs`, and `ci.yml` holds no ancestry check. Not loosened in substance.

### Conditions 7 to 10
- **7, met.** `pre-pr.mjs` `resolveEnv` resolves only `runner.temp` and the one base expression; any other `${{ }}`, `secrets.*` and `github.token` included, is refused by name. A `${{` in a `run:` body is refused. The token step is in `SKIP`, and locally the script runs with `ANCHOR=0`, so `anchor.mjs` is never called.
- **8, met.** A base that is not 40 lowercase hex exits 1; so does one that is not an ancestor of `HEAD`, or not in the repository. Neither writes to `GITHUB_OUTPUT`.
- **9, met.** `GATE_FULL` holds all eight paths. `(^|/)package\.json$` matches every `package.json`.
- **10, met.** WORKFLOW → Pre-PR gate carries the sentence word for word.

### F10 in `infra/ci/image.sh`
It meets conditions 1 to 3:
- `/app/apps/web/tests` must be absent;
- the header name is searched over all of `/app`;
- `198.18.` is searched only in `/app/apps`, `/app/packages` and `/app/bin`;
- no `client-address*` file is allowed;
- the container runs with no network, no capabilities and `no-new-privileges`.

1. **The control does not prove the search sees the web bundle.** It finds `AUTH_ROUTES` under `/app/packages` only. Every search sends its errors to `/dev/null`. So a `/app/apps/web/build` the image user cannot read, or that grep skips, would make all three searches pass blind. The bundle is the most likely place for the seam to leak.

   Fix: add a second control that finds a string known to be in the server bundle, for example `grep -rIl -e x-sveltekit-version /app/apps/web/build/server` must be non-empty, or exit 1. Shown red by pointing the control at a string that is absent.

### Not verified
- That `classify()`'s `deploy` key covers `Dockerfile` and `.dockerignore` (gate=full). Not re-read here.
- That the new tests for P3 and condition 8 pass on this sha. I read the code, not a run.

---

## Build review: round 2 at 4175e70d

**Accept, with two small pins to add (1, 2).** Read only; nothing run.

**devops-143's fixes:**
- **F10 control: met.** `image.sh` must now find `x-sveltekit-version` under `/app/apps/web/build/server`, or it exits 1 before any search, so an unreadable bundle can no longer pass blind. `tests/ci/pre-pr-batch.test.ts` pins that line.
- **Token sentence: met.** `build-notes.md` C21 now says the token is in the whole step's environment, dispatch included, and that only `anchor.mjs` is limited to `pull_request`.
- **actionlint: accepted.** The CI step reads the version and the per-platform sha256 from `infra/ci/actionlint.json` and runs `sha256sum -c` on every download, before extracting.
- **ci-e2e exit rule: accepted.** The one loosened clause writes `E2E_STEP_SKIPPED=1` to `$GITHUB_ENV` on the affected-only line, immediately before its one `exit 0`. The marker is set only on the path that already skips, so it adds no new way to skip. The leg guard still fails closed on a missing clock line (L1).

**qa-143's pins at a47134d0:**
- **`tests/ci/cairn-token-step.test.ts` (my three pins): met.** Each pin is shown red on a copy:
  - the run body must be exactly `bash infra/ci/cairn-changes.sh`, with no `${{`, and exactly one cairn step may hold the token;
  - the script uses none of `GH_TOKEN`, `curl`, `wget`, `gh` or `nc`;
  - both base checks come before the first `git diff`.
1. **Missing: the "only `node` call" half of my second pin.** A `node -e "fetch(...)"`, `python3 -c …` or `bash -c "$(…)"` line in the script passes today. Add: the script's only interpreter call is `node infra/ci/anchor.mjs`. Red: a `node -e` line in a copy.
- **`tests/ci/gitleaks-pin.test.ts` (condition 6): met for the step.** The whole step is compared as an exact object, so each of these fails:
  - `|| true` or `--exit-code 0`;
  - an added `--config`;
  - `BASE="HEAD"`;
  - a step-level `if`, `continue-on-error` or `timeout`.
  
  `.gitleaksignore` is pinned by sha256, and a change needs my review.
2. **Missing: what reaches the step from outside it.** Gitleaks also loads a `.gitleaks.toml` from the scanned repository's root, and reads `GITLEAKS_CONFIG` from the environment. An earlier step can also set that variable through `$GITHUB_ENV`. Neither exists today. Add:
   - no `.gitleaks.toml` or `.gitleaks.*` config file at the repository root;
   - `GITLEAKS` appears nowhere in `ci.yml` outside the pinned step;
   - the `guard` job has no `if:` and no `continue-on-error` (ci-workflow pins the `if`; add `continue-on-error`).
   
   Red: a copy with `GITLEAKS_CONFIG` in the guard job's `env:`, and a fixture `.gitleaks.toml`.

### Not verified
- That `pre-pr.mjs`'s local actionlint cache path (no longer under `/tmp`) is not shared with another user. Not read.
- That the guard job is a required status check on `main` (outside this loop; noted only).

---

## Build review: 143e rebuild (e25eb002) and the final batch 4b96a6b1..d990e4b2

**Accept.** One finding (1) is recommended; it does not block the verdict. Read only, no runs. Run 4 is the lead's report: Docker engine 29.10.1, all three legs green, one wait matched by title and one by prefix, slot-waits exit 0 on each leg.

**The rebuild (e25eb002):**
- **The shipped config:** `apps/web/vite.config.ts` has a 0-line diff against `origin/main` (condition 1, in its strongest form).
- **The test config:** `tests/e2e/vite.preview.config.ts` is `mergeConfig(base, {preview: {proxy: {'/api/auth': e2eAuthProxy(target)}}})`.
  - The target is read from the base's own entry (condition 4).
  - `mergeConfig` replaces the function value, so only the e2e `configure` runs.
  - Only `serve.ts` passes `--config`, so A3 holds by structure. Condition 5 has no variable left to apply to.
- **The CLI flags:** `--port … --strictPort` choose a loopback port, as on `main`. `--host`, the flag that would widen the bind, is absent and now pinned: `tests/ci/e2e-address.test.ts` fails on `--host`, `--host=…` or `-h` in any harness preview command. F11's equality test covers `preview.host` and other proxy keys in the config.
- **The wait list:** `expected-waits.json` holds R3.5 and the two `rate-limit.spec.ts` tests, which run on the shared address against the real limit (A5).

**F4: closed by test** (c6116cb7). Vite's real proxy runs `e2eAuthProxy` in front of a stub server on a loopback port, and the stub records what it receives:
- the `x-e2e-client-address` header never reaches it;
- `x-forwarded-for` is the e2e address for a valid header, and the socket address for an invalid header or none;
- a browser-sent `x-forwarded-for` never survives.

Red by mutation: comment out `removeHeader`, and the upstream sees the header (`red-run.md`).

**The final batch:**
- **85f3c326:**
  - Every `slot('B/…')` must pass `SHARED`, and the detector is shown able to fail (a bare call, and one with a private address).
  - F7's state file may not be shared with another spec, red on `pia.json`.
  - These guard test fidelity, not security. Accepted.
- **99817ba5:**
  - V3's provider slot moves onto `SHARED`.
  - F7 gets its own seeded user, Fay: a test fixture with no manager seat and the shared test password.
  - No product code changes.
- **4ee06a35, 2f6100db, 3669045c, 7307f3f5 (S2 by path prefix):**
  - The rule is as agreed. A prefix match needs:
    - a non-empty title that starts with a listed spec followed by ` › `;
    - an address exactly `shared`;
    - a path that starts with the prefix.
  - One invalid `byPrefix` entry refuses the whole list.
  - `tests/ci/slot-waits.test.ts` shows each part red: the address variants (`Shared`, `shared `, `sharedx`, empty), the prefix inside a path or in lower case, a spec not listed or matched without its separator, and a missing or blank title even under the prefix. byTitle stays exact: own keys only, no substrings.
- **d990e4b2:** the blank-title case. A list holding `""` or a blank key still fails a blank-titled line, with a control that a real title passes.
- **A null title (Gate 17):** no change wanted. In the real script a null, missing or non-string title is refused by name: `nonEmpty(t)` is false, and the line is reported as "a sign-in wait with no test title" with its line number. The crash qa saw happened only in the mutant with the title check removed, where `rec.title.startsWith` throws on `null`. That still fails closed, and the real script never reaches it.

**Should slot-waits.mjs refuse a list with a blank title key outright? Yes, as hygiene.** It gives no reach today: a line's title must be non-empty before the key lookup, so a blank key can never admit anything, and d990e4b2 proves it. But a blank key, or an empty reason, can only be a mistake. Refusing it matches how `byPrefix` already validates its entries. Add: every `byTitle` key and every reason must be a non-empty string, or the list is invalid and the check exits 1. Red: a list with `"": "x"`, and one with a listed title whose reason is `""`.

1. **Recommended: a control for the record itself.** A missing or empty `slot-waits.jsonl` counts as zero waits and passes, which is correct when no test waited. But if `support.ts` stopped writing records (a renamed `.auth` path, or a changed `appendFlow`), S2 would pass blind. Every slot already writes `slot-calls.jsonl`, so the leg check should also require that file to exist and be non-empty on a leg that ran specs. Red: point the check at a missing calls file. Not gating: the waits that S2 exists to catch are written by the same unchanged `slot()`.

### Not verified
- Run 4's artifacts and logs (taken from the lead's report).
- That Vite's dev-server proxy, used by the F4 test, and the preview proxy share the same proxy code path. Both take `proxy` options through Vite's proxy middleware; I did not trace it.

---

## Build review: the record's positive control (09728fe4..2a38c27e)

**Accept.** Finding 1 of the final read is closed. Read only; run 5 (calls lines 76, 44 and 3 per leg; slot-waits exit 0; exit 1 on real leg output with the calls file removed) is the lead's report.
- **The control.** `slot-waits.mjs` needs at least one JSON line with a non-empty `path` in `slot-calls.jsonl`. A line that does not parse fails. A missing calls argument or file counts as zero calls and fails, naming "no slot calls recorded". So the argument is optional in syntax only and fails closed in effect.
- **The marker** (`E2E_STEP_SKIPPED` exactly `1`) skips only this control. The list's validity and every wait line are still checked, and a step that skipped has no waits to check.
- **List hygiene, my two points.** A blank or whitespace `byTitle` key, or a reason that is not a non-empty string, refuses the whole list.
- **The explicit title check** is now redundant defence (Gate 21), and is recorded as such, not as a guard with teeth. With blank keys refused, a blank title cannot match by title. Without its title check, a `null` title would throw in the prefix match and still exit 1. Keeping it is right: it names the line instead of crashing.
- **Pins.** `tests/ci/slot-waits.test.ts` holds that `support.ts` writes `slot-calls.jsonl` and that the `ci.yml` step passes exactly that file as the third argument. It is shown red on a dropped or renamed argument.

Cosmetic, not a finding: line 2 of `slot-waits.mjs` still shows the two-argument usage. Line 15's usage message is correct.

---

## The pre-PR check runs `pnpm audit` locally

**The Principal's decision (2026-12-03): the pre-PR check keeps running `pnpm audit --audit-level high` from the developer's machine**, as `ci.yml`'s `lint` job does. This is seceng's recommendation.
- **What is sent, and to whom.** The lockfile's package names and versions, development packages included, go to npm's advisory service at `registry.npmjs.org`, from the machine's IP address. No source code, secrets or environment values are sent.
- **Why nothing new is disclosed.**
  - The repository is public, lockfile included (the lead checked with `gh repo view`: PUBLIC).
  - `pnpm install`, which the pre-PR check already runs from the same machine, asks the same registry for the same packages from the same address.
  - The only extra fact an observer learns is "this address audited this package list", which the install already implies.
- **What running it gains.** A newly published vulnerability is caught before the PR, not after a merge turns `main` red.
- **Result.** The audit passed on both local pre-PR runs on 2026-12-03, with the picomatch exemption removed. CI's audit step remains the proof.

### Not verified
- The exact request pnpm 12 sends (the endpoint and the body's fields), beyond package names and versions.

---

## Follow-ups (the lead files them at close)

- **`infra/ci` ships in the runtime image (P3).** `Dockerfile` copies the build stage's whole `/app` into the runtime, and `.dockerignore` does not drop `infra/`. So the CI scripts are in the production image: the deploy-real sweep, the image checks and the pre-PR check. The app runs none of them.
  - This is least privilege and SBOM noise, not a hole: the files hold no secrets, and reading them needs code execution in the container.
  - Fix: copy into the runtime stage only what `bin/polycarpic` needs, or exclude `infra/ci` in `.dockerignore` after checking that nothing in the image calls it.
- **`process/cairn/reviews/POLY-150/build-review.md:157` quotes the dummy auth-secret fixture.** It is the same value as the POLY-150 and POLY-143 `.gitleaksignore` entries. gitleaks does not flag that line today, since it has no keyword context. Reword it so the fixture is named, not quoted, so that a rule update cannot turn it into a new finding.

---

## Build review: 86f26e54..828ad705

**Accept.** Read only. The real-image runs (the clean image exits 0; a derived image with the full name planted under `/app/apps/web` exits 1 and names the file) and gitleaks over `origin/main..828ad705` ("no leaks") are the lead's and devops-143's reports.
- **F10's self-match fix (ec521001 → 828ad705).** `image.sh` writes the header as `x-e2e-client-""address` inside the `sh -c '…'` block. The inner shell joins it into the full name before `grep` runs, so the script's own bytes no longer match its search. No path is excluded, and the search still covers all of `/app`.
- **The tests (bc9b0975, `tests/ci/image-f10.test.ts`).** My condition is in:
  - a positive case: the full name is found under `/app/apps` and elsewhere, and is still the only file named when the real script sits beside it;
  - a fake tree holding the real `infra/ci/image.sh` passes clean;
  - `image.sh` holds no contiguous name anywhere.
  
  A mis-split turns two cases red. `e2e-address.test.ts` now pins only the shape of the `hdr=` search line. That is a looser pin, but it is covered: image-f10 runs the real block and shows it finding the name.
- **The `.gitleaksignore` pin (2154b953)** is the sha256 of the reviewed file (`a08a3535…12f4`), computed independently by qa-143 and the lead, and matching mine.
- **d7fc9c33** changes a test file only (a bounded wait for the otel count line). No security bearing.

---

## Build review: the receiver race fix (7f615fea) and the local secret scan (P11, a7c02d79)

**Accept both.** Read only.

**`live_session_ids` (7f615fea).** A session file removed between the listing and its read is skipped. A directory gone between the existence check and the listing gives `{}`. `PermissionError` still raises.
- No security control reads that result. It feeds the telemetry receiver's own lifecycle: the session count, the reaping, and the "ever non-empty" flag that arms an idle shutdown.
- The worst a wrong "no sessions" can do is stop local telemetry early. It grants nothing and hides nothing from CI or the tracker.
- The POLY-10 rule still holds: the caller checks that the directory exists before any lifecycle decision, so a missing directory is still read as unknown, not empty.

**The local secret scan (`infra/ci/pre-pr.mjs`, P11), against the addendum I agreed:**
- **The version.** It comes from the CI step's own single `V=x.y.z` line. None, or two, is refused with exit 2.
- **The invocation.** It must be exactly CI's line, or the check refuses.
- **The binary.** The PATH gitleaks runs only if `gitleaks version`, with one leading `v` removed, equals the pin exactly. Missing or another version fails the step by name. It is never skipped and never downloaded.
- **The command.** `gitleaks git --redact --no-banner --log-opts <merge-base>..HEAD .` runs in the clean checkout, with no report file. The range covers the same commits as CI's, because the PR base is main's tip.
- **The environment.** Every `GITLEAKS_*` variable is removed before the scan, my addition.
- **Failure.** A finding (exit 1) fails the step, and the rest of the run continues.
- **The tests (`tests/ci/pre-pr-gitleaks.test.ts`).** Each of the above is shown red, with controls: a stand-in that records its own arguments and environment, and a stand-in at the pin that does run. The version compare is exact, not a prefix or a number. The GITLEAKS_ strip is shown together with a control that the recorder can see such a variable.

Recorded, not a finding: the local binary's checksum is not checked, because there is no pinned darwin build. It runs as the user, like any PATH tool, and CI's checksummed scan still decides.
