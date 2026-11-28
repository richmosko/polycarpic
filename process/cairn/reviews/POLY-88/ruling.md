# POLY-88 ruling (gate 1): Google and GitHub sign-in, the token on every claim

Architect, 2026-11-28. This file is re-issued whole and replaces the first issue (54e49b13) and its addendum A1 (0d73d8dd). No build had
started on either. It carries:
- seceng's token conditions (S1 to S10, `seceng-conditions-token.md`) and OAuth conditions (O1 to O17 and the wording limits,
  `seceng-conditions.md` @ 109695be);
- the lead's decisions in `process/DECISIONS.md` @ 074c5a47 (O10 no provider tokens stored, O7 link and unlink mailed, the pages built to
  DESIGN, Name kept, no token-to-names endpoint);
- DESIGN flow 5.15 @ 7961c1d2.

Code read at d560a806. Library read: better-auth and @better-auth/core 1.7.18 dist.

## Measured facts (read from the 1.7.18 dist; no run)

- F1. `generateState` puts the request's `serverContext` into the state record, and the callback reads it back through
  `getOAuthState().serverContext`. `addOAuthServerContext()` sets it from a before-hook on `/sign-in/social`; the client cannot set it. Body
  `additionalData` is client-set and is spread into the state record's top level.
- F2. With a database, the state is a `verification` row (identifier hashed, value plain JSON, 10 minutes) plus a signed `state` cookie. The
  callback deletes the row and expires the cookie. Our handler rolls back a failed callback and strips its Set-Cookie, so as built a refused
  callback leaves both in place.
- F3. The `/sign-in/social` body accepts `additionalParams` (added to the authorize URL), `additionalData`, `loginHint`, `scopes`,
  `requestSignUp` and `idToken`.
- F4. Google's default `getUserInfo` decodes the ID token and passes `email_verified` through as `emailVerified`, whatever its type. Neither
  the token exchange nor any other provider call carries a signal.
- F5. An IdP sign-in for an existing user with no linked account links implicitly unless `accountLinking.disableImplicitLinking` is true
  (seceng F1, high). `/link-social` refuses a different email unless `allowDifferentEmails`.
- F6. The installed deploy guard (`compose-allow.json`, changed only by `install.sh`) pins each service's secrets. A guard refusal lifts
  once another ops bundle is installed. A release whose mounted secret file is missing fails its config check and is quarantined
  permanently.
- F7. `set-secret` accepts only the names that the current release's render mounts.
- F8. The tests stand in for the providers by stubbing `globalThis.fetch` at the provider hosts (`tests/db/helpers/auth.ts` `oauth()`,
  `auth-signup-invite.test.ts` `github()`).

## R1. The database refuses a null token (S1)

New migration `0025_provider_sign_in.sql`, a custom migration with its snapshot, following 0023's role pattern.
- `app.claim_invitations(bytea, text)` and `app.accept_invitations(bytea)` keep their signatures, owner and grants.
- Each starts with `IF $1 IS NULL THEN RAISE EXCEPTION 'invitation_required' USING ERRCODE = '42501'`.
- Every `($1 IS NULL OR i.token_hash = $1)` becomes `i.token_hash = $1`.
- Accept's `$1 IS NULL AND NOT v_verified` check is removed. The rest is unchanged: the bootstrap clause, the lock order, `lock_timeout`.
- New `app.invitation_live(bytea) RETURNS boolean`: owned by poly_govern, `search_path = ''`, EXECUTE to poly_auth only, and listed in
  `definers.json`. It is true when an unclaimed, unrevoked, unexpired row has that hash, and it takes no email and returns nothing else. Only
  R4's mapping calls it, after a failed callback, to tell `address` from `invite_only` (seceng's limit B). seceng rules on this function.
- The O7 notices: in the same migration, `mail_outbox.kind` gains `provider_linked` and `provider_unlinked`. A trigger on `account`
  (`AFTER INSERT OR DELETE`, where `provider_id IN ('google','github')`) writes the notice and an `audit_event` row in the same transaction,
  on every path.
  - Fixed text, naming the provider only ("Google", "GitHub") and never the provider's address.
  - The first account row of a user created in that transaction (`signup_txid` set) writes neither: a sign-up is not a link.

`packages/tenancy/src/invitation.ts`: `claimInvitation(tx, { email, tokenHash })` and `acceptInvitations(tx, { tokenHash })` take a
32-byte `Buffer`, with no null in the type. Add `invitationLive(tx, tokenHash)`. `invitation.ts` stays the only file that names the
definers.

## R2. Where the proof comes from: by route, never by body (S1, S2, S3, S8)

`user-hooks.ts`: `TOKEN_LESS` is deleted. `proofFor(ctx)` returns the 32-byte hash, or throws `invitationRequired()`:
- `/sign-up/email`: the hash of `body.invitationToken`.
- `/callback/:id`: `getOAuthState()?.serverContext?.invitation`, which must be exactly 64 lowercase hex characters. `userCreateBefore` also
  requires `data.emailVerified === true` there.
- Every other path, `/magic-link/verify` included, throws. `disableSignUp: true` stays pinned (S8).

The claim uses the IdP's `data.email` together with the hash. The definer matches both, so a different address finds no row and is refused,
never downgraded (S2). Only the row the token names is claimed (S3). If `userCreateAfter` cannot read the request state (unmeasured), the
before-hook keeps the hash on the `withContextFreeTx` client's state instead.

## R3. `/sign-in/social` and `/link-social`: the closed body, the state, the redirect targets (S4, O1 to O4, O13)

- **Body.** `/sign-in/social` takes exactly `{ provider, invitationToken? }`. `/link-social` takes exactly `{ provider }`. Any other key is
  400 `{"code":"body_refused","message":"body_refused"}`: `callbackURL`, `newUserCallbackURL`, `errorCallbackURL`, `additionalData`,
  `additionalParams`, `loginHint`, `scopes`, `requestSignUp`, `disableRedirect`, and `idToken` (which keeps its existing 400).
- **Redirect targets (O3).** The hook sets them itself:
  - `callbackURL` `/` (the web gate routes onward);
  - `newUserCallbackURL` `/settings/second-step?setup=1`;
  - for a link, `callbackURL` `/settings?link=ok`.

  If a before-hook cannot replace body values in 1.7.18 (unmeasured; the builder measures it first), the hook instead requires them to equal
  these constants.
- **`ourOrigin` (O3).** It resolves with `new URL(value, origin)` and compares origins. O3's eight cases are each refused.
- **Order on `/sign-in/social`:**
  1. An unconfigured provider is 404 `{"message":"Not found"}`.
  2. A present `invitationToken` that is not canonical is 403 `{"code":"invitation_required","message":"invitation_required"}`.
  3. Then the hook calls `addOAuthServerContext({ provider: <id>, invitation?: <sha256 hex> })`.
- **The token never leaves.** No database read happens at this step. The plaintext goes in no URL, no log and no row; only the hash is in
  the state row, for at most 10 minutes (S4 option b; residue for seceng).
- **Provider mix-up (O4).** The callback refuses a state whose `serverContext.provider` is not `:id` (the `provider` class in R4).
- **Clearing the state.** After a failed callback, the handler reads the state row (restored by the rollback) for R4's mapping, then deletes
  it outside the rolled-back transaction. The answer expires the state cookie.
- **Rate limits (O13).** `LIMITED` gains `/sign-in/social` and `/link-social`. `/callback/*` stays, one bucket per provider.
- **Login CSRF and replay (O1, O2).** PKCE S256 and `state` as the library does them, pinned by test per O1. `redirect_uri` is built from
  `PUBLIC_ORIGIN`; a forged `Host` gives the same value. `/callback/github/x` is 404 (pinned).
- **The token in the page (S4).** `/sign-up` keeps `no-referrer` and `no-store`. The provider buttons stay `aria-disabled` until the page has
  read the token and called `replaceState`.
- **What the field accepts.** The code field takes the 43-character code or the whole link. The page extracts the `invitation` value, trims
  it, and sends only that, in the body (seceng limit C). The field is `autocomplete="off"` and is cleared after submit.

## R4. One answer per outcome on the callback (S5, S7, O11, T-96; DESIGN 5.15)

`handler.ts` rewrites every failed `GET /callback/:id`, after the rollback. The answer is a 302 with an empty body, `cache-control:
no-store`, and no Set-Cookie except the clearing of the state cookie. Nothing is ever answered as JSON, the 42501 at commit included.
`<p>` below is `:id` (`google` or `github`, from the route template, never echoed from input). "Started on Sign up" means the state carried
an invitation hash; with no readable state, the answer is the Login one.

| Outcome | Location | When |
|---|---|---|
| address | `/sign-up?error=address&provider=<p>` | the state's hash is live (`invitation_live`) **and** the failure is the hook's `invitation_required` or `unable_to_get_user_info` (an unverified Google address; no primary verified GitHub address) |
| invite-only | `/sign-up?error=invite_only&provider=<p>` | every other refusal that depends on the address or the invitation: no token, a dead token, `account_not_linked`, signup disabled, bootstrap without a token, **and any code not listed below** (fail closed) |
| provider error | `/sign-in?error=provider&provider=<p>`, or `/sign-up?…` if started on Sign up | `state_not_found`, `state_mismatch`, `please_restart_the_process`, a provider mismatch (O4), an IdP `error=` such as `access_denied`, a failed token exchange; the codes are measured at build and kept in one const |
| timeout | `/sign-in?error=timeout&provider=<p>`, or `/sign-up?…` | R8's deadline fired |

- **S5.** A token-less callback for an invited address gives the same status, Location, Set-Cookie list and body as one for an address with
  no invitation, as do a password account and an account linked only to the other provider (seceng limit A).
- **No rows.** The rollback leaves no `user`, `account`, `session` or membership row, and nothing waits for a code. Entering the code starts
  a new flow.
- **Bootstrap (S7).** On an empty instance, the bootstrap address with no token is invite-only and no user is written. The same address with
  the token is seated.
- **With a session (a link).** A failure goes to `/settings?link=refused`, or to `?link=provider` or `?link=timeout` by the same rules. This
  covers a different or unverified email, an identity linked to another user, and a link whose starting session was revoked (O6). A success
  goes to `/settings?link=ok`.

## R5. The held sign-in (O11)

- `HELD_REDIRECT_GET` gains `/callback/:id`. A held TOTP user gets a 302 to `/sign-in/second-step?with=code`, with the two-factor cookie
  only: no session cookie and no handle.
- `passkeyOnlyHold`'s GET answer becomes `/sign-in/second-step?with=passkey`, on the magic-link path too.
- An owner or manager without a second step lands on the gate (`/settings/second-step`).
- `trustDevice` stays refused.

## R6. The hand-entered code (S6)

There is no new route. DESIGN's Invitation code field feeds `/sign-up/email` and `/sign-in/social`, both already in `AUTH_ROUTES` and in
`LIMITED`. The server accepts only the canonical 43 characters, and any other value gets the single 403. No endpoint turns a code into
names (DECISIONS @ 074c5a47); `invitation_live` is reachable only through a completed provider round trip.

## R7. Provider rules, linking, tokens at rest, password (C-05, O5, O6, O8, O9, O10, O17)

- **`google.ts` (new).** A `getUserInfo` override: it decodes the ID token's payload and returns null unless `email_verified === true` and
  `email` is a string. `false`, absent and `"false"` are therefore refused. The image is `undefined`.
- **Scopes.** Google: `openid email profile`, with no `access_type`. GitHub: exactly `read:user user:email`, and the profile email is never
  read (as built).
- **`account.accountLinking`** is pinned to `{ enabled: true, disableImplicitLinking: true, trustedProviders: [], allowDifferentEmails:
  false, requireLocalEmailVerified: true, updateUserInfoOnLink: false, allowUnlinkingAll: false }`. `storeAccountCookie` is unset.
- **Linking (S9).** `/link-social` and `/unlink-account` stay step-up. Linking claims nothing, because the definers act only for a user
  stamped in the same transaction.
- **Tokens (O10, criterion 4 re-worded in place).** `accountDropTokens` replaces `accountDropIdToken` on the account create and update
  hooks. It sets `accessToken`, `refreshToken` and `idToken` to null. `encryptOAuthTokens: true` stays pinned as a backstop.
- **Password (O17).** `emailAndPassword.minPasswordLength: 12` and `maxPasswordLength: 128`, set explicitly. They apply on `/sign-up/email`,
  `/reset-password` and `/change-password`.

## R8. One deadline per callback (R-24, O12)

- `provider-deadline.ts` (new). `handler.ts` runs each `/callback/:id`, `/sign-in/social` and `/link-social` request inside an
  `AsyncLocalStorage` scope holding `AbortSignal.timeout(10_000)`.
- `installProviderDeadline()` wraps `globalThis.fetch` once, when `createAuth` runs. Inside such a scope, every fetch has the scope's signal
  composed into its own (`AbortSignal.any`). That covers BetterAuth's token exchange, `github.ts`'s two calls and anything else; fetches
  outside a scope are untouched.
- When the scope's signal has fired, R4 answers `timeout`.
- The total, 10 s, is under the 15 s idle-in-transaction limit. `redirect: 'error'` stays in `github.ts`.
- **Harness rule:** a deadline test installs its hanging stand-in (one that honours `init.signal`) before it builds the auth instance, so the
  wrapper wraps the stand-in.

## R9. Configuration and the box (O15, O16)

- **Registry (`packages/config`).** New rows `OAUTH_GOOGLE_CLIENT_ID_FILE` and `OAUTH_GITHUB_CLIENT_ID_FILE` (line; auth and web). The
  `OAUTH_*_SECRET_FILE` rows stay auth-only.
- **On, off, refused.** A file holding exactly `none` is off:
  - both files of a provider `none`: the provider is off;
  - both real: it is on, with the id matching `^[A-Za-z0-9._-]{8,200}$`;
  - one of each: `half_configured`, and start is refused in every `APP_ENV`;
  - on with `TLS_MODE=private-ca`: refused.
- **`Config.providers`** lists the providers that are on. `apps/auth/src/main.ts` passes them to `authOptions`; web passes the list to its
  pages.
- **The plain names.** `GOOGLE_CLIENT_SECRET` and `GITHUB_CLIENT_SECRET`, plus the existing `OAUTH_*_SECRET` stems, refuse start.
- **BetterAuth's logger** goes through ours, and drops each error's `data` argument (O16).
- **Web holds the client id, not a boolean (O16, against seceng's preference).** The id is public: it is in every authorize URL. A boolean
  would need a second source that can drift from auth's files. Web mounts the two id files only, never a secret. seceng rules.
- **Compose and policy** (`staging.yml`, `prod.yml`, `compose-allow.json`). Auth mounts `oauth_google_client_id`, `oauth_google_secret`,
  `oauth_github_client_id` and `oauth_github_secret`; web mounts the two `_client_id` names.
- **`provision.sh`** writes `none` into each of the four files when it is absent, and never overwrites. **`provision-check.sh`**:
  `files_for` gains the names, and the duplicate-value rule exempts `none`.

## R10. Who builds what (disjoint paths)

**backend-lead (POLY-88e):**
- `packages/db/migrations/0025_*` and `meta/`; `packages/db/sql/definers.json`
- `packages/tenancy/src/invitation.ts`
- `packages/auth/src/{user-hooks,route-policy,options,handler,second-step,github,index}.ts`, plus the new `google.ts` and
  `provider-deadline.ts`
- `packages/config/src/{registry,check,index}.ts`
- `apps/auth/src/main.ts`
- the notice text under `apps/worker/src/jobs/` (path to add to 88e)
- `infra/compose/{staging,prod}.yml`, `infra/deploy/compose-allow.json`, `infra/provision.sh`, `infra/provision-check.sh`
- `docs/INFRA/**`

`apps/web/src/hooks.server.ts` is not changed by anyone.

**frontend-lead (POLY-88f):**
- `apps/web/src/routes/sign-in/**` and `apps/web/src/routes/sign-up/**`, built to DESIGN 5.15 (the placeholder pages go)
- the provider rows in `apps/web/src/routes/settings/**` (the Sign-in and second step section)
- new files under `apps/web/src/lib/auth/`, including `providers.server.ts`, which reads `config.providers`

**qa-engineer (POLY-88d):** `tests/**`, `packages/**/*.test.ts`, `apps/web/**/*.test.ts`, `infra/ci/changes.mjs`.

## R11. Routes for each DESIGN state (answers ux-designer-88)

| DESIGN state | Route and trigger |
|---|---|
| login.html #in-flight, sign-up.html #in-flight | client-side, while `POST /api/auth/sign-in/social` runs; a non-200 answer shows provider-error |
| login.html #provider-error / #timeout | `/sign-in?error=provider&provider=<p>` / `/sign-in?error=timeout&provider=<p>` |
| sign-up.html #default | `/sign-up` opened from the link; the token is read once, then stripped from the address bar |
| sign-up.html #manual | `/sign-up` with no token |
| sign-up.html #wrong-code | the 403 `invitation_required` from `/sign-up/email`, or from `/sign-in/social` for a code that is not canonical; one message |
| sign-up.html #invite-only | `/sign-up?error=invite_only&provider=<p>` |
| sign-up.html #address | `/sign-up?error=address&provider=<p>` |
| sign-up.html #provider-error | `/sign-up?error=provider&provider=<p>` or `/sign-up?error=timeout&provider=<p>` (one Sign up text for both, per DESIGN) |
| settings.html #provider-linked | `/settings?link=ok`, after a 302 from the callback |
| settings.html #provider-link-refused | `/settings?link=refused`; `?link=provider` and `?link=timeout` read as on Login |
| settings.html #provider-unlink | `POST /api/auth/unlink-account` after Confirm it's you; 200, then the page reloads its rows from `GET /api/auth/list-accounts` |
| settings.html #provider-last | the page derives it from `list-accounts` (one account, no `credential` row); the server refuses the same unlink with BetterAuth's 400 (the code is measured and pinned) |

An unknown `error` or `provider` value renders the plain page. The page never echoes the query.

## R12. Test seam for qa

- **Stand-ins.** The F8 pattern. The helper throws on any fetch it does not stub to `accounts.google.com`, `oauth2.googleapis.com`,
  `www.googleapis.com`, `github.com` or `api.github.com`, so CI makes no real provider call. The R8 deadline stand-in follows the harness rule.
- **The answers.** The status codes and bodies are those of R3 and R4. Each refusal asserts its exact Location or code, and each has a
  positive twin.
- **Definers.** 42501 with the message `invitation_required`. `invitation_live` returns true only for a live hash.
- **Notices.** One `mail_outbox` row and one `audit_event` row per link or unlink, in the same transaction, and none on a sign-up.
- **Logs (O14, O16).** A Caddy-log test sends `code` and `state` under `/api/auth/callback/*`. A captured log of the provider suite's error
  paths holds no client secret, `code`, `state`, provider token or invitation token.
- **Enumeration (O13).** The dist enumeration runs on an instance configured with both providers.

## R13. Staging proof (criterion 1), for the Principal

The edge: staging admits the allowed IP, then basic auth. The callback is the browser's own navigation back, so it carries the browser's
cached basic-auth credentials. Google and GitHub never call the box, and the token exchange goes out from auth. It therefore works from the
allowed IP with no edge change (unmeasured until step 6). If the browser asks for the basic-auth password again, entering it continues the
10-minute flow.

1. **Google** (console.cloud.google.com, a project "polycarpic-staging"):
   - Consent screen: External; Testing; test users = the Google address you will invite.
   - Scopes: `openid`, `email` and `profile` only; these need no Google review. Authorized domain: staging's registrable domain.
   - An OAuth client of type Web application, with the single redirect URI `https://<staging host>/api/auth/callback/google` and no
     JavaScript origins.
   - Keep the client ID and the secret. Prod gets its own client later (O2).
2. **GitHub** (Settings, then Developer settings, then OAuth Apps, then New; an OAuth App):
   - Homepage `https://<staging host>`; callback `https://<staging host>/api/auth/callback/github`; Device Flow off.
   - Generate a secret. On that GitHub account, the invited address is primary and verified.
3. After the merge, staging's deploy is held by the installed guard (F6) and keeps its release. On the box, run `provision.sh --stage host`
   and then `install.sh` from a reviewed checkout of the merge commit, as INFRA §7.1 step 6 does. backend-lead writes the exact lines into
   INFRA by gate 3. In that order the `none` files exist before the guard lifts.
4. The next staging deploy turns healthy. Sign in shows no provider buttons, and `POST /api/auth/sign-in/social` for Google answers 404.
5. `sudo polycarpic-ops set-secret --staging` each of `oauth_google_client_id`, `oauth_google_secret`, `oauth_github_client_id` and
   `oauth_github_secret`. Then run the restart line it prints (auth, web).
6. Run `polycarpic user invite <google address>` and `polycarpic user invite <github address>`. Open each printed link, choose the matching
   button and consent. Observe:
   - you land on Settings with the set-up dialog open, signed in;
   - on Sign in, Continue with Google for a second invited address that has not been claimed shows Sign up's "Invitation needed".

## R14. Migration note

0025 changes the claim rule and adds a function and a trigger. It writes no data. Invitations already issued stay live, and their links carry
the token, so they still work. Claimed rows are untouched. No route could make a token-less claim before 0025. Expired staging invitations
are re-issued for R13. Password accounts on staging with fewer than 12 characters still sign in (O17).

## R15. Standing guards this trips (seceng rules on any exemption)

| Guard | Why it trips | Owner |
|---|---|---|
| route-policy tests, `AUTH_ROUTES` | the entries are unchanged; the hook bodies change (closed body, server-set targets, 404, provider in the state) | backend builds, qa tests |
| routing-pool tests | the state row is written and deleted outside our transactions | qa |
| adapter lint | not tripped (checked) | — |
| options pins (`options.test.ts`, `options-137.test.ts`) | `accountLinking`, password lengths, scopes, `LIMITED`; `disableSignUp` stays | qa |
| dist enumeration | new option rows; it now runs with providers configured (O13) | qa; seceng rules each row |
| CSP, set-cookie source test | the CSP does not change (O14); the state cookie and its clearing join the set-cookie list | qa |
| `imports` layer guard | `better-auth/api` named imports only; `node:async_hooks` in packages/auth; `invitation.ts` stays the only file naming the definers | backend |
| `DB_AREAS` | each new `tests/db` file is listed under `auth` | qa |
| definer allowlist | `app.invitation_live(bytea)` added; the trigger function's row added | backend, qa |
| generated freshness | the 0025 snapshot and journal | backend |
| compose, config, provision tests | the four names, the web/auth split, `none`, `half_configured`, the private-CA refusal, H10 and `files_for` | qa (tests), backend (code) |

## R16. Doc work in this loop

- **ARCH** (architect, at the verdict): §3.1c states the token rule in place of "needs a verified email when no token is given". The
  packages/auth row gains the Google override, the deadline, the hash in the state, no stored provider tokens, and the notices.
- **SECURITY** (seceng): C-01 and C-05 drop "until POLY-88"; C-04 gains `/sign-in/social` and `/link-social`; R-24 states the deadline;
  O10 and O7.
- **INFRA**: backend-lead (R10).
- **PRD**, invitation story (for the product-manager): "An invitee whose Google or GitHub account uses a different address from the one
  invited cannot accept with that provider; they sign up by password from the invitation, or the owner re-invites the provider's address."

## For the lead

- L1. R9's box wiring (four mounted names, `none` files, provision and policy) adds about half a day to 88e. Recommend.
- L2. The paths that need adding: `apps/worker/src/jobs/**` to 88e (the notice text), and `apps/web/src/routes/settings/**` stays within
  88f's `apps/web/**`.
- L3. Web holding the public client id rather than a boolean (R9) is my call against seceng's preference; seceng rules.

## Verdict checklist (pre-registered)

1. Criterion 1: R13 steps 4 to 6, with the Principal's notes on POLY-88.
2. Criterion 2 with S5 and limit A:
   - per provider, the invite-only cases give identical answers;
   - no rows are written and the state row is gone;
   - `address` appears only with a live token.
3. Criterion 3 with O11: per provider, `?with=code` for TOTP and `?with=passkey` for passkey-only, with no session cookie; an unenrolled
   owner or manager lands on the gate.
4. Criterion 4 (re-worded, O10): `access_token`, `refresh_token` and `id_token` are NULL after a sign-up, a second sign-in and a link.
5. Criterion 5 with O5, O6, O8 and S9:
   - implicit linking is refused for a verified local user;
   - a link needs a session and step-up, and a different, unverified, already-linked or revoked-session link is refused;
   - an invitation stays live after a link, and the last account cannot be unlinked;
   - the notices are written per R1.
6. Criterion 6 with O9: Google `false`, absent and `"false"` are refused; GitHub non-primary, unverified and error are refused; the scopes
   are exactly equal.
7. S1: pgTAP for the viewer, manager, owner, operator and bootstrap rows, each red with the branch restored.
8. S2, S3, S7 and O4: a different IdP email, one row per token, bootstrap with and without the token, a cross-provider state.
9. S4, O1 to O3: no token or hash in the authorize URL; the hash is in the state row; the state is cleared after a refusal; O3's eight
   redirect cases; the forged `Host`; `/callback/github/x` is 404.
10. R8 and O12: a hanging stand-in gives `timeout` within 11 s, with nothing written and the pool's idle count restored.
11. R9 and O15: `half_configured` and private-CA with a provider each refuse start; `none` is off; web mounts no secret; the plain names
    refuse start.
12. O13, O14, O16, O17: the limits, the enumeration with providers configured, the log scans, and 11/12/129 characters on the three
    password paths.
13. R15's guards are green, and seceng has ruled each exemption.

## Assertions that would pass a wrong build

| Assertion | The wrong build it passes | What closes it |
|---|---|---|
| "token-less callback creates no user" | one that refuses every callback | the positive twin with the token |
| "the answers are identical" | both answers 500, or both `provider` | the exact Location `invite_only` |
| "address shown for a mismatch" | `address` for any token | a dead token with a mismatch gives `invite_only` |
| "the definer refuses null" | it refuses for another reason | SQLSTATE and message, plus the right hash passing |
| "no token in the authorize URL" | no token was sent | send one; assert its hash is in the state row |
| "the provider tokens are not stored" | no account row was written | the row exists; then a second sign-in and a link |
| "the GitHub scopes" | a third scope added | exact set equality |
| "the timeout" | the stand-in rejected at once, or the token call was not covered | the stand-in hangs on the token endpoint; assert at least 9 s and the pool restored |
| "the held redirect" | the user had no second step | the two-factor cookie is present and there is no session cookie |
| "implicit linking off" | the local user was unverified | a verified local user (O5) |
| "linking claims nothing" | the link itself failed | the account row was added and the invitation is live |
| "last account kept" | the user had a password | an OAuth-only user |
| "notice on link" | a service-side send | assert the `mail_outbox` row in the same transaction, and one for a direct poly_auth insert |
| "bootstrap refused" | the instance was not empty | assert the user count is 0 first |
| "unverified Google refused" | the email differed too | the same email, only the claim differs |
| "password minimum" | only sign-up was tested | all three paths, with the reset token unspent |
| "no buttons" | the page failed to render | the page renders, and the private-CA line or the no-row state is asserted |
| "the log holds no secret" | only the happy path was scanned | scan the error paths |

## Follow-ups (for the lead to file)

1. POLY-1.0, before POLY-164: a deploy refuses, without quarantining it, a candidate that mounts a missing secret file (F6).
2. On POLY-129: the token-to-names check before the account step (already a condition there, per DECISIONS @ 074c5a47).
3. POLY-M2: Sign in keeps `next` through a provider sign-in (R3 fixes `callbackURL` to `/`; the web gate routes onward).

## Addendum A2: seceng's list @ 7b373d70, exactly (the last addendum)

This is the only addendum. The text of A2 @ bd5bc2d4 is withdrawn: R4, R11 and `app.invitation_live` stand as in R1 to R15 (DECISIONS: the
address page).
1. **`invitation_live`.**
   - **Caller:** EXECUTE to poly_auth only, revoked from PUBLIC, listed in `definers.json`. The only call site is R4's mapping in
     `handler.ts`, after the rollback, with the hash from the server-set `serverContext`; a test asserts no other file calls `invitationLive`.
   - **Reach:** only through a completed IdP round trip on `/callback/:id`, under the 5-a-minute limit. It has no route of its own, and no
     request value goes into it.
   - **Return:** a boolean only, with no email taken and no entity, role, inviter, address or expiry given. It returns false for null and
     never raises. `STABLE`, `SECURITY DEFINER`, `search_path = ''`.
   - **Page:** `/sign-up?error=address&provider=<p>` shows neither address and carries no token. A dead token with a mismatch gives
     `invite_only`.
   - **pgTAP:** true only for a live row; false for claimed, revoked, expired, unknown and null; poly_app, poly_operator and PUBLIC are
     refused; each test is red against a body that returns true.
2. **R8, the wrapper.**
   - It is installed once, and a second install throws.
   - The scope's signal is composed into both an `init.signal` and a `Request` argument's signal.
   - A fetch outside a scope is untouched; a concurrent request tests it.
   - `timeout` is decided by the scope's `signal.aborted`, never by matching an error message.
3. **R9.** Web applies auth's private-CA rule: no provider is on in private-CA mode.
4. **R3, one form.** Delete the sentence "If a before-hook cannot replace body values … these constants". The rule is now one sentence:
   either the hook sets the targets, or the client must send exactly the constants. The builder measures, keeps one, and a test pins it.
5. **Tests.**
   - A cross-origin `POST /link-social` is refused (T6).
   - A callback carrying a session and a sign-in state goes to `/settings?link=refused` and writes no user (T8).
   - A second sign-in with the same provider writes no outbox row (the O7 trigger).
