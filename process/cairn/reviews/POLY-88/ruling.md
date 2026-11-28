# POLY-88 ruling (gate 1): Google and GitHub sign-in, the token on every claim

Architect, 2026-11-28. Sources read: POLY-88.md and every comment; `seceng-conditions-token.md` (S1 to S10 below); DECISIONS 2026-11-28
(every new claim needs its token); SECURITY C-01 "What proves the email", C-04, C-05, R-22 to R-24, T-96; ARCH §3.1, §3.1c; DESIGN
flows 5.1 (sign-up, sign-in, the .local line). Code read at d560a806. Library read: better-auth 1.7.18 and @better-auth/core 1.7.18 dist.

## Measured facts this ruling rests on (read from the 1.7.18 dist; no run)

- F1. `generateState` (better-auth `oauth2/state.mjs`) puts the request's `serverContext` into the state record, and the callback reads it back
  through `getOAuthState().serverContext`. `addOAuthServerContext(values)` (better-auth `api/state/oauth.mjs`) sets it from a before-hook on
  `/sign-in/social`, and the client cannot set it. Body `additionalData` is client-set and is spread into the state record's top level.
- F2. With a database, `storeStateStrategy` is `database`: the state is a `verification` row (identifier hashed by our `storeIdentifier`,
  value plain JSON, 10 minutes) plus a signed `state` cookie. The callback deletes the row and expires the cookie. Our handler rolls back a
  failed callback and strips its Set-Cookie (`withoutCookies`), so as built a refused callback leaves both in place.
- F3. The `/sign-in/social` body accepts `additionalParams` (added to the authorize URL), `additionalData`, `loginHint`, `scopes`,
  `requestSignUp` and `idToken`.
- F4. Google's default `getUserInfo` decodes the ID token without checking `email_verified`. It passes the claim through as `emailVerified`,
  whatever its type. The token exchange (`validateAuthorizationCode`, through `fetchRefusingRedirects`) sends no signal and has no timeout.
- F5. `link-account.mjs`: an IdP sign-in for an existing user with no linked account links implicitly unless `disableImplicitLinking` is
  true. `/link-social` refuses a different email unless `allowDifferentEmails`.
- F6. The installed deploy guard (`compose-allow.json`, changed only by `install.sh`) pins every service's secrets and env files. A refusal by
  the guard is `guard-<rule>`, which lifts once another ops bundle is installed. A release whose mounted secret file is missing fails its
  config check and is quarantined permanently (INFRA §7.1, the set-secret step).
- F7. `set-secret` accepts only the names that the current release's render mounts.
- F8. The current tests stand in for the providers by stubbing `globalThis.fetch` at the provider hosts (`tests/db/helpers/auth.ts` `oauth()`,
  `auth-signup-invite.test.ts` `github()`). Google's ID token is unsigned in the stand-in. F4 explains why that passes.

## R1. The database refuses a null token (S1)

New migration `0025_invitation_token_required.sql`, generated as a custom migration with its snapshot. It follows 0023's role pattern and
redefines `app.claim_invitations(bytea, text)` and `app.accept_invitations(bytea)` with the same signatures, owner and grants:
- Each function starts with `IF $1 IS NULL THEN RAISE EXCEPTION 'invitation_required' USING ERRCODE = '42501'`.
- Every `($1 IS NULL OR i.token_hash = $1)` becomes `i.token_hash = $1`.
- The `$1 IS NULL AND NOT v_verified` check in accept is removed, since it now has nothing to guard.
- Nothing else changes: the bootstrap clause, the lock order and `lock_timeout` stay as they are.

`packages/tenancy/src/invitation.ts`: `claimInvitation(tx, { email, tokenHash })` and `acceptInvitations(tx, { tokenHash })` take a
`Buffer` of 32 bytes, with no null in the type. `hashInvitationToken` stays for the password path. The definer allowlist is unchanged.

## R2. Where the proof comes from: by route, never by body (S1, S2, S3, S8)

`user-hooks.ts`: `TOKEN_LESS` is deleted. `proofFor(ctx)` returns the 32-byte hash, or throws `invitationRequired()`:
- `/sign-up/email`: the hash of `body.invitationToken` (as today).
- `/callback/:id`: `getOAuthState()?.serverContext?.invitation`. This must be exactly 64 lowercase hex characters, or the hook throws. In
  `userCreateBefore` the hook also refuses unless `data.emailVerified === true` (the boolean, not a string).
- Every other path, `/magic-link/verify` included, throws. Magic-link sign-up stays `disableSignUp: true` (S8; `options-137` and the dist row
  stay as they are).

The claim uses `data.email` (the IdP's address) together with the hash. The definer matches token and email together, so a valid token with
a different IdP address finds no row and is refused, not downgraded (S2). The definer also seats only the row the token names, so another
live invitation for the same address stays live (S3). If `userCreateAfter` cannot read the request state after BetterAuth's transaction
(unmeasured), the before-hook keeps the hash on the `withContextFreeTx` client's state, and the after-hook reads it from there.

## R3. Carrying the token through the redirect (S4)

Option (b) of S4: only the hash travels, in BetterAuth's state record.
- The browser posts `{ provider, callbackURL, newUserCallbackURL, errorCallbackURL?, invitationToken? }` to `/api/auth/sign-in/social`.
- The route hook first checks that the provider is configured (404, as below). It then checks the token's canonical form with
  `decodeInvitationToken`; a bad token is the 403. Last, it calls `addOAuthServerContext({ invitation: <sha256 hex> })`.
- The hook makes no database read at this step. There is no oracle and no lock is held across the redirect.
- If any other string field of the body contains the token, the answer is the 400 `body_refused`. This keeps the plaintext out of
  `callbackURL`, and so out of the state row.
- The body is closed on `/sign-in/social` and `/link-social`. Any key outside the list above is the 400 `body_refused`: `additionalData`,
  `additionalParams`, `loginHint`, `scopes`, `requestSignUp`, `disableRedirect` and `idToken`. `idToken` keeps its existing 400 message.
  `/link-social` also refuses `invitationToken`.
- Whether `hooks.before` sees `invitationToken` once zod has parsed the body is unmeasured. The builder measures it first, in the thin
  slice. If the key has been stripped, the hook reads it from a clone of `ctx.request`'s JSON.
- A refused or failed callback clears the state as a successful one does. After the rollback, the handler deletes the `verification` row for
  the request's `state` query value, outside the rolled-back transaction. Its answer carries the clearing Set-Cookie for the state cookie,
  with BetterAuth's attributes.
- `/sign-up` keeps `no-referrer` and `no-store`. The provider buttons render `disabled` until `onMount` has read the token and called
  `replaceState` (as built).
- Residue: the hash sits in a poly_auth-readable row for at most 10 minutes. It is not a credential on any route, since every route that
  claims takes the plaintext or the server-set state. seceng rules on it.

## R4. One answer per class on the callback (S5, S7, T-96)

`handler.ts` rewrites every failed `GET /callback/:id`, after the rollback, to a fixed answer. The answer is a 302 with an empty body,
`cache-control: no-store`, no Set-Cookie except the clearing of the state cookie, and one of two Locations:

| Class | Location | BetterAuth outcome (codes measured at build and listed in a const) |
|---|---|---|
| depends on the address or the invitation | `/sign-in?error=invite_only` | the hook's `invitation_required`; `account_not_linked`; `unable_to_get_user_info` (GitHub has no primary verified address; Google has `email_verified` not `true`, R7); signup disabled; **any code not in the provider row** |
| does not depend on the address | `/sign-in?error=provider` | `state_not_found`, `state_mismatch`, `please_restart_the_process`, an IdP `error=` (for example `access_denied`), a failed or timed-out token exchange (`invalid_code` or the code measured) |

Codes the list does not name go to `invite_only` (fail closed). A token-less callback for an invited address and one for an address with no
invitation give the same status, Location, Set-Cookie list and body (S5). With a session present (a link flow), every failure goes to
`/settings?link=refused` and a success to the `callbackURL` the page gave. Nothing is held server-side waiting for a code: the rollback leaves
no `user`, `account`, `session` or membership row. The hand-entered code (R6) starts a new flow. The bootstrap address with no token on an
empty instance is refused with no user written. It gets its own test (S7), and its positive case, with the token, seats the bootstrap user.

## R5. The held sign-in on the provider paths (comments of 2026-11-20 and 2026-11-21)

`HELD_REDIRECT_GET` gains `/callback/:id`. A held TOTP user gets a 302 to `/sign-in/second-step?with=code`: the two-factor cookie is kept,
and no session or handle cookie is sent. `passkeyOnlyHold`'s GET answer becomes `/sign-in/second-step?with=passkey`, on the magic-link path
too. The second-step matcher already covers `/callback/:id` (`SIGN_IN_PATHS`).

## R6. The hand-entered code (S6)

There is no new route. The code field DESIGN puts on Sign up, before the account step (filled from the link, or typed), feeds both ways in:
`/sign-up/email` (password) and `/sign-in/social` (provider). The page trims surrounding whitespace before it sends the code. The server
accepts only the canonical 43 characters, and every refusal is the single 403 `invitation_required`. Both routes are in `AUTH_ROUTES`.
`/sign-in/social` joins `LIMITED` (5 a minute per IP and path; C-04's list gains it). The invite-only message on Sign in links to `/sign-up`.
Checking a typed code before the account step (DESIGN: "validated, names the inviter and the entity") is not built here; it is a POLY-129
follow-up.

## R7. Provider rules and options (C-05, S9; criteria 4 and 6)

- `google.ts` (new): a `getUserInfo` override, like `github.ts`. It decodes the ID token's payload as BetterAuth does, returns null unless
  `email_verified === true` and `email` is a string, and gives the image as `undefined`.
- Google scopes stay at the defaults (`openid email profile`). GitHub's are pinned to exactly `read:user`, `user:email`.
- `account.accountLinking` is pinned to `{ enabled: true, disableImplicitLinking: true, allowDifferentEmails: false }`. There is no
  `trustedProviders`, and `requireLocalEmailVerified` stays at its default. An IdP sign-in therefore never links to an existing user without a
  session (C-05), and a password user adds Google from Settings.
- `/link-social` stays `stepUp` + `realDomainOnly`. It runs under `withAuthSession`, so the definers never run (they act only for a user
  stamped in the same transaction). Linking claims nothing (S9, S10).
- `encryptOAuthTokens: true` and `accountDropIdToken` stay as built. A test reads the row: the access and refresh tokens decrypt to the
  stand-in's values, and `id_token` is NULL.

## R8. A deadline on the calls to the provider (R-24)

`provider-deadline.ts` (new): after `createAuth`, each configured provider's `validateAuthorizationCode` and `getUserInfo` are wrapped in a
4,000 ms deadline. The wrapper finds them as `widenTwoFactorMatcher` does, and throws unless exactly the configured providers are found.
`github.ts` passes `AbortSignal.timeout(4000)` on each of its two fetches. Worst case is three calls in sequence (12 s), which stays under
poly_auth's 15 s idle-in-transaction limit; real-world latency is unmeasured. Residue: the wrapped token exchange is not aborted. Its fetch
outlives the answer, but it holds no pool connection, because the rollback has released it. That is a follow-up.

## R9. Configuration and the box (comment of 2026-11-11, item 2)

- Registry rows (`packages/config`): `OAUTH_GOOGLE_CLIENT_ID_FILE` and `OAUTH_GITHUB_CLIENT_ID_FILE` (line; services auth and web; not
  required). The existing `OAUTH_*_SECRET_FILE` rows stay auth-only.
- A client id file that holds exactly `none` means the provider is off. Otherwise the id must match `^[A-Za-z0-9._-]{8,200}$`, or the
  config is refused as `invalid`.
- `Config.providers` lists `google` and/or `github` only in real-domain mode, and only when the id is real. For auth, a real id also needs
  its secret file, or auth refuses to start (`not_set`).
- `apps/auth/src/main.ts` passes `google` and `github` from `config.providers`. Web lists `config.providers` to the two pages.
- Compose (`staging.yml`, `prod.yml`) and the policy (`compose-allow.json`): auth mounts the four names `oauth_google_client_id`,
  `oauth_google_secret`, `oauth_github_client_id` and `oauth_github_secret`. Web mounts the two client ids only, never a secret
  (INFRA §2's rule).
- `provision.sh`: when a file is absent, it writes `none` into each client-id file and a random placeholder into each secret file, and it
  never overwrites. `provision-check.sh`: `files_for` gains the names, and its duplicate-value rule exempts `none` in the client-id files.
- INFRA's secrets table and the runbook (R13) say this. Every name is set with `set-secret`, so there is no new command and no env file.

## R10. Who builds what (disjoint paths)

**backend-lead (POLY-88e):**
- `packages/db/migrations/0025_*.sql` and `meta/`
- `packages/tenancy/src/invitation.ts`
- `packages/auth/src/{user-hooks,route-policy,options,handler,second-step,github,index}.ts`, plus the new `google.ts` and `provider-deadline.ts`
- `packages/config/src/{registry,check,index}.ts`
- `apps/auth/src/main.ts`
- `infra/compose/{staging,prod}.yml`, `infra/deploy/compose-allow.json`, `infra/provision.sh`, `infra/provision-check.sh`
- `docs/INFRA/**`

`apps/web/src/hooks.server.ts` is not changed by anyone: web already answers 404 for `/api/auth`.

**frontend-lead (POLY-88f):**
- `apps/web/src/routes/sign-in/{+page.svelte,+page.server.ts}` and `apps/web/src/routes/sign-up/{+page.svelte,+page.server.ts}`
- new `apps/web/src/lib/auth/ProviderButtons.svelte` and `apps/web/src/lib/auth/providers.server.ts` (reads `config.providers`)
- the `error=invite_only` and `error=provider` messages; the line for no provider (R11)

**qa-engineer (POLY-88d):** `tests/**`, `packages/**/*.test.ts`, `apps/web/**/*.test.ts`, `infra/ci/changes.mjs` (DB_AREAS).

## R11. Screens, for ux-designer-88

- A provider button calls `/sign-in/social` with `callbackURL` (the safe `next`, or `/`) and with `newUserCallbackURL`
  `/settings/second-step?setup=1`. On Sign up it also sends the code.
- Private-CA mode uses DESIGN's .local line. On a real domain with no provider configured, a different line is needed (ux writes it).
- The invite-only message must also cover "you already have a password account". It points to the invitation email, the code on Sign up, and
  password sign-in, and names no cause.
- The Settings UI for linking is not in this loop (L2).

## R12. Test seam for qa

Stand-ins: the `oauth()`/`github()` pattern (F8). The helper throws on any fetch to `accounts.google.com`, `oauth2.googleapis.com`,
`www.googleapis.com`, `github.com` or `api.github.com` that it does not stub, so CI makes no real provider call. The deadline stand-in never
resolves. Seam (all paths under `/api/auth`):
- `POST /sign-in/social`:
  - success: 200 `{url, redirect:true}`.
  - a provider that is not configured: 404 `{"message":"Not found"}`.
  - a non-canonical token: 403 `{"code":"invitation_required","message":"invitation_required"}`.
  - a closed-body key, or the token inside another field: 400 `{"code":"body_refused","message":"body_refused"}`.
  - the 6th request in a minute: 429.
- `GET /callback/:id` with no session:
  - a new user: 302 to `newUserCallbackURL`, with the session and `__Host-poly_handle` cookies.
  - an existing user with no second step: 302 to `callbackURL`.
  - held: 302 to `/sign-in/second-step?with=code`, or `?with=passkey` for a passkey-only user.
  - refused: the R4 table.
- `GET /callback/:id` with a session: 302 to `callbackURL`, or to `/settings?link=refused`.
- Definers: SQLSTATE 42501 with the message `invitation_required`.

## R13. Staging proof (criterion 1), for the Principal

The edge first: staging admits only the allowed IP, then basic auth. The callback is the browser's own top-level navigation back from Google
or GitHub, so it carries the browser's cached basic-auth credentials for the origin. Google and GitHub never call the box. The token exchange
goes out from auth. So the callback works from the Principal's allowed IP, and the edge needs no change (unmeasured until step 6). If the
browser asks for the basic-auth password again on the way back, entering it continues the flow, which lasts 10 minutes.

1. **Google** (console.cloud.google.com, a new project "polycarpic-staging"):
   - OAuth consent screen: External, publishing status Testing, test users = the Google address you will invite.
   - Scopes: only `openid`, `email` and `profile`. These are non-sensitive, so there is no Google review. Authorized domain: staging's
     registrable domain.
   - Credentials: an OAuth client ID of type Web application. Authorized redirect URI:
     `https://<staging host>/api/auth/callback/google`. No JavaScript origins. Keep the client ID and the client secret.
2. **GitHub** (Settings, then Developer settings, then OAuth Apps, then New; an OAuth App, not a GitHub App):
   - Homepage `https://<staging host>`; callback `https://<staging host>/api/auth/callback/github`; Device Flow off.
   - Generate a client secret. On that GitHub account, make the address you will invite the primary email, and verify it.
3. Once the PR has merged, staging's deploy is held by the installed guard (F6). Nothing breaks: staging keeps its release. On the box, run
   `provision.sh --stage host` and then `install.sh` from a reviewed checkout of the merge commit, as INFRA §7.1 step 6 runs them
   (backend-lead confirms the exact lines in INFRA at gate 3). In that order the placeholders exist before the guard lifts, so no deploy can
   start without them.
4. Watch the next staging deploy turn healthy. Then Sign in and Sign up show the line for no provider, and `POST /api/auth/sign-in/social`
   for Google answers 404.
5. `sudo polycarpic-ops set-secret --staging oauth_google_client_id`, then `oauth_google_secret`, `oauth_github_client_id` and
   `oauth_github_secret`, pasting each value. Then run the restart line that set-secret prints (auth and web).
6. `polycarpic user invite <google address>` and `<github address>` on staging; each prints a link. Open each link in the allowed browser,
   choose the matching Continue button, and consent. Observe: you land on `/settings/second-step?setup=1`, signed in. Observe too: on Sign in,
   Continue with Google for an invited address that has not been claimed shows the invite-only message.

## R14. Migration note (staging holds test data)

0025 changes only the claim rule. Invitations already issued stay live, and their emailed or printed links (which carry the token) still
work. Claimed rows are untouched. No route could make a token-less claim before 0025, so none exists to reconcile. The migration has no data
step. Staging invitations that have expired are re-issued for R13.

## R15. Standing guards this trips (seceng rules on any exemption)

| Guard | Why it trips | Owner |
|---|---|---|
| route-policy tests, `AUTH_ROUTES` | `AUTH_ROUTES` itself is unchanged; the hook bodies change for `/sign-in/social` and `/link-social` (closed body, token, 404) | backend builds, qa tests |
| routing-pool tests | the state row is written and deleted outside our transactions (as the magic-link request already is) | qa |
| adapter lint (`drizzleAdapter`) | not tripped; checked | — |
| options pins (`options.test.ts`, `options-137.test.ts`) | `accountLinking`, the GitHub scopes, `LIMITED` gains `/sign-in/social`; `disableSignUp` stays | qa |
| dist enumeration | new option rows (`accountLinking.*`, scopes) | qa; seceng rules each row |
| CSP, set-cookie source test | the authorize URL is a navigation, so `connect-src` and `form-action` are unaffected; the state cookie and the clearing Set-Cookie join the set-cookie list | qa |
| `imports` layer guard | `better-auth/api` named imports only; no new package edges; `invitation.ts` stays the only file naming the definers | backend |
| `DB_AREAS` | each new `tests/db` file is listed under `auth` | qa |
| definer allowlist | signatures unchanged, no edit; the pgTAP bodies change | qa |
| generated freshness | the 0025 snapshot and journal | backend |
| compose, config, provision tests | the four names, the auth/web split, placeholders, H10/files_for, the registry rows, `none` | qa (tests), backend (code) |

## R16. Doc work in this loop

- ARCH (architect, at the verdict): §3.1c drops "needs a verified email when no token is given" and states the token rule, and the
  packages/auth row gains the Google override, the deadline and the state hash.
- SECURITY (seceng): C-01 and C-05 drop their "until POLY-88" sentences; C-04 gains `/sign-in/social`; R-24 states the deadline.
- INFRA: backend-lead, as listed in R10.
- PRD invitation story, the one sentence (for the product-manager): "An invitee whose Google or GitHub account uses a different address from
  the one invited cannot accept with that provider; they sign up by password from the invitation, or the owner re-invites the provider's
  address."

## For the lead

- L1. Box wiring as in R9 (four mounted names, `none` placeholders) adds about half a day to 88e. Alternative: client ids in a new env file
  (needs provision flags, a new H10 file, and a redeploy rather than a restart to change). Recommend R9.
- L2. Settings "Connected accounts" UI: the API and its tests are in this loop, the screen is a follow-up. Recommend.
- L3. Checking the typed code before the account step (DESIGN) moves to POLY-129, where the inviter and entity exist. Recommend.
- L4. Every refusal that depends on the address shows the invite-only message (R4), "account exists, not linked" included. It shows nothing
  about whether an account exists. Recommend.

## Verdict checklist (pre-registered)

1. Criterion 1: R13 steps 4 to 6 observed by the Principal; their notes are on POLY-88.
2. Criterion 2 with S5: for each provider, a token-less callback for an invited address and one for an address with no invitation give
   identical answers (`invite_only`); no rows are written; the state row is gone.
3. Criterion 3: for each provider, TOTP gives 302 `?with=code` and passkey-only gives `?with=passkey`; neither sends a session cookie.
4. Criterion 4: the account row's tokens decrypt to the stand-in's values, and `id_token` is NULL, after both a sign-up and a later sign-in.
5. Criterion 5 with S9: a link needs a session and step-up; a different or unverified email is refused; a live invitation stays live after a
   link.
6. Criterion 6: Google with `email_verified` set to false or to `"true"` (a string) is refused; GitHub with an address that is not primary,
   or not verified, is refused; the GitHub authorize scope is exactly the two.
7. S1: pgTAP, for viewer, manager, owner, operator and bootstrap rows, a null hash raises 42501 `invitation_required`, and each test is red
   with the branch restored.
8. S2, S3, S7: a token with a different IdP email is refused; one token claims one row; bootstrap without the token is refused; bootstrap
   with it is seated.
9. S4: the authorize URL holds neither the token nor its hash; the state row holds the hash and not the plaintext; after a refusal the state
   row is gone and the cookie cleared.
10. R8: the hanging stand-in answers `provider` in 4 to 8 s and writes nothing.
11. R9: auth refuses a real id with no secret; `none` turns the provider off; web mounts no secret; there are no buttons in private-CA mode.
12. The guards (R15) are green, and seceng's ruling is recorded against each exemption.

## Assertions that would pass a wrong build

| Assertion | The wrong build it passes | What closes it |
|---|---|---|
| "token-less callback creates no user" | one that refuses every callback | a positive case with the token in the same harness |
| "the two answers are identical" | both answers 500 | assert the exact Location `invite_only` |
| "the definer refuses null" | it refuses for another reason (no user in context) | SQLSTATE and message, plus the same call with the right hash passing |
| "no token in the authorize URL" | the test sent no token | send one; assert the state row holds its hash |
| "the state row has no plaintext" | no state row was written | assert the row exists before the callback |
| "the tokens are encrypted" | no account row was written | assert the row exists and decrypts to the stand-in's values |
| "the ID token is not stored" | the stand-in sent no ID token | the Google stand-in sends `id_token` |
| "the GitHub scopes" | there is no scope parameter at all | assert the set equals exactly the two |
| "the timeout" | the stand-in rejected at once | the stand-in hangs; assert at least 4 s |
| "the held redirect" | the user had no second step | assert the two-factor cookie is set and there is no session cookie |
| "linking claims nothing" | the link itself failed | assert the account row was added and the invitation is live |
| "one row per token" | neither row was claimed | the named row is claimed and the other is live |
| "bootstrap refused" | the instance was not empty | assert the user count is 0 first |
| "unverified Google refused" | the email differed too | the same email, only `email_verified` differs |
| "different IdP email refused" | the token was bad | the same token with the right email passes in a twin fixture |
| "no buttons" | the page failed to render | assert the line for no provider is present |

## Follow-ups (for the lead to file)

1. POLY-1.0 (before POLY-164): the deploy refuses, without quarantining it, a candidate whose render mounts a missing secret file. Today
   that is a permanent quarantine (F6).
2. POLY-M2: the Settings "Connected accounts" screen (link and unlink Google or GitHub), designed first.
3. POLY-M1, on POLY-129: check a typed or linked code before the account step, and name the inviter and the entity.
4. POLY-1.0: abort the token exchange at the deadline (R8's residue), when better-auth exposes a fetch or signal option.

## Addendum A1: the Settings link screen is designed (DESIGN @ 7961c1d2), so it is built in this loop

This replaces L2 and follow-up 2.
- frontend-lead adds the Settings rows for Sign-in and second step (Google and GitHub: Link, Unlink, the unlink dialog, the last way in),
  under `apps/web/src/routes/settings/**`. That adds to R10's list and touches no other path in it.
- The rows list each provider in `config.providers`. The browser reads its linked accounts from `GET /api/auth/list-accounts` (open, with a
  session), which already exists, so there is no new backend function.
- Link posts `/api/auth/link-social` (`provider`, `callbackURL` `/settings?link=ok`). Unlink posts `/api/auth/unlink-account`. Both are in
  the step-up class, so a stale stamp opens Confirm it's you first.
- The last way in: `account.accountLinking.allowUnlinkingAll` stays unset (BetterAuth then refuses to unlink a user's only account). The
  options pin and the dist row assert it is absent. qa adds: unlinking the only account of a provider-only user is refused, and the account
  row stays.
- Seam additions: a link success is a 302 to `/settings?link=ok`; a refusal is a 302 to `/settings?link=refused` (R4). The unlink refusals
  are BetterAuth's 400 `FAILED_TO_UNLINK_LAST_ACCOUNT`, and 403 `step_up_required` from our hook. The code is measured and pinned at build.
