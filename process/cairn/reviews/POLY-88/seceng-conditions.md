# POLY-88 — seceng conditions: the OAuth flow, linking, tokens, edge and secrets

Written before the gate-1 ruling. The token conditions (1–10) in `seceng-conditions-token.md` stand; I re-read them against the tree and found no fault. These conditions (O1–O16) cover the rest. The ruling carries each one or says why not. Each has: **Stops** (the attack), **Test** (what must be shown, red on the fault), **Wrong build passes** (what a test that is too weak would let through).

Read from the tree (better-auth 1.7.18, `packages/auth`, `apps/web`, `infra/caddy`) before writing; line references are to the installed library under `node_modules/.pnpm/better-auth@1.7.18`.

## Findings in the built code that these conditions answer

- **F1 (high). Implicit linking is on.** `handleOAuthUserInfo` (`dist/oauth2/link-account.mjs`) links a provider identity to an existing user with the same email, with no session, when the IdP says `emailVerified` and the local user is `emailVerified`. Neither `disableImplicitLinking` nor `accountLinking` is set in `options.ts`. A user created through a provider is verified; so is any user BetterAuth marks verified later. The R-23 attacker (a GitHub account that still holds a verified former-employer address, a Workspace admin minting the address) then signs straight into a real member's account: no token, no session. A viewer has no second step, so this is read access to a household's finances. Not reachable today only because no provider is configured.
- **F2 (medium).** `/sign-in/social` is not in `LIMITED` (`options.ts`). Each call writes a `verification` row, unauthenticated.
- **F3 (medium).** No timeout on the IdP calls: BetterAuth's token exchange and our `githubUserInfo` `fetch` (`github.ts`) set no signal (R-24).
- **F4 (medium).** The held-sign-in 302 covers `/magic-link/verify` only (`HELD_REDIRECT_GET`, `handler.ts`); the callback is a GET navigation too. The `42501`-at-commit refusal answers JSON to a navigation.
- **F5 (low).** The OAuth state record carries no provider id; a state minted for one provider is accepted at the other's callback.

## Conditions

**O1. PKCE and `state` on both providers.**
Stops: code interception and injection; login CSRF (an attacker's code finishing in the victim's browser).
Test: the authorize URL for each provider carries `code_challenge` with `code_challenge_method=S256` and a `state`; the token request sends the matching `code_verifier`. A callback with a valid `state` but without the signed `state` cookie (another browser), with a replayed `state`, with an expired one (> 10 min), or with a `state` cookie from a different flow is refused, writes no user, account or session row, and leaves the `verification` row consumed or absent.
Wrong build passes: a test that only checks the authorize URL; a test that replays within the same cookie jar only.

**O2. Redirect URI exactness.**
Stops: code theft by a redirect to a path or host we do not serve.
Test: the `redirect_uri` sent to each provider equals `<PUBLIC_ORIGIN>/api/auth/callback/<id>` exactly, built from config, never from a request header (`Host`, `X-Forwarded-Host`). A request with a forged `Host` produces the same `redirect_uri`. Runbook (INFRA): each OAuth app registers exactly that one URL; staging and production are separate OAuth apps with separate secrets; no wildcard, no `localhost` entry on the production app. GitHub accepts a sub-path of the registered callback, so `/api/auth/callback/github/<anything>` must 404 (the allowlist already does; pin it).
Wrong build passes: comparing against a value read back from the same options object.

**O3. No open redirect after sign-in, link or error.**
Stops: a phishing link that signs the victim in and lands them on an attacker page, or carries a code/handle off-origin.
Test: the server sets `callbackURL`, `newUserCallbackURL` and `errorCallbackURL` itself on `/sign-in/social` and `/link-social`; client values are ignored or refused. Until then, `ourOrigin` must resolve with `new URL(value, origin)` and compare origins. Cases, each refused: `//evil.example`, `/\evil.example`, `/\t/evil.example`, `/%09/evil.example`, `/%2F/evil.example`, `https:evil.example`, `javascript:…`, an absolute URL on another port or scheme of our host. `body.additionalData` is refused on `/sign-in/social` (it is spread into the state record).
Wrong build passes: a test of `//x` and `/\x` only. The tab case: the URL parser drops ASCII tab and newline, so `/\t/evil.example` becomes `//evil.example` in the browser while `value[1]` is a tab. I have not checked whether BetterAuth's own origin check catches it; the test decides.

**O4. Provider mix-up.**
Stops: a flow started for one provider finished at the other's callback.
Test: the provider id goes into the state through `addOAuthServerContext` (server-set, never from the body) and the callback refuses a state whose provider is not `:id`. A Google-minted state at `/callback/github` is refused with no rows written.
Wrong build passes: relying on the code exchange failing at the wrong IdP.

**O5. Implicit linking off; linking only from a signed-in session (F1).**
Stops: the R-23 attacker reaching an existing account by email match; C-05's rule.
Config pinned by `options.test.ts`: `account.accountLinking = { enabled: true, disableImplicitLinking: true, trustedProviders: [], allowDifferentEmails: false, requireLocalEmailVerified: true, updateUserInfoOnLink: false }`; `storeAccountCookie` unset. `trustedProviders` stays empty because a trusted provider skips the `emailVerified` check.
Test per provider: an existing user with `email_verified = true` and no account row for the provider; a provider sign-in for the same verified address with no session adds no `account` row, no session, and answers the generic refusal. Then the same user, signed in, links from Settings and the row is added.
Wrong build passes: a test where the local user is unverified (the default `requireLocalEmailVerified` refuses it anyway and hides F1).

**O6. Linking from Settings: CSRF, session, same email.**
Stops: a cross-site request that links the attacker's identity to the victim; a link finished after the session that started it was revoked; a link to a different address.
Test: `/link-social` is step-up (`requireRecentAuth`), POST, refused cross-origin (the hook's origin check). The link callback is refused when the starting session was revoked in between (`isLinkSessionLive`), when the IdP email differs from the user's, when the IdP email is unverified (Google `email_verified=false`; GitHub no primary-verified entry), and when the identity is already linked to another user. Each leaves no `account` row. A link claims no invitation (token condition 9).
Wrong build passes: testing only the happy path and "no session → 401".

**O7. A link and an unlink are each mailed to the account's address.**
Stops: a quiet persistent login path. A linked provider survives a password reset (C-02 revokes sessions, not accounts).
Test: the database writes a notice into `app.mail_outbox` in the same transaction as an `account` insert or delete for a provider row, on every path (C-03 notices pattern, fixed text, no provider email or name beyond "Google"/"GitHub"); an `audit_event` row too. Settings lists linked providers.
Wrong build passes: a notice sent by the service after commit (skipped on the error path, absent on a direct `poly_auth` write).

**O8. Unlinking.**
Stops: an account left with no way in; a stolen session removing the owner's provider.
Test: `/unlink-account` needs a fresh step-up; `allowUnlinkingAll` stays unset (false); an OAuth-only user cannot unlink their last account (pinned, not left to the default).
Wrong build passes: a test with a user who still has a password.

**O9. C-05 per provider, at our code, not the library's default.**
Stops: T-03 and T-96 via an unverified or unowned email.
Google: `email_verified` from the ID token returned by the token endpoint. Refused when `false`, absent, or the string `"false"`. `/sign-in/social` with `idToken` stays refused (the hook). Scopes are `openid email profile` only; no `access_type=offline`.
GitHub: `githubUserInfo` stays the override; scopes exactly `read:user user:email` (`disableDefaultScope` not set, no `scope` added). Refused when `/user/emails` has no entry both `primary` and `verified`, when the matching entry is verified but not primary, when `/user/emails` errors or times out, and when `/user` profile email differs (the profile email is never read).
Test: one mocked-IdP test per refusal above, each leaving no user, account or session; the authorize URL's `scope` asserted exactly.
Wrong build passes: asserting `scope` contains the two (a third scope passes); a mock that returns `primary:true, verified:true` for every entry.

**O10. Provider tokens at rest (recommendation: store none).**
Stops: a database read or backup leak yielding live provider tokens.
Nothing in the product calls Google or GitHub after the sign-in, and `/get-access-token` and `/refresh-token` are blocked. Recommended: the account hook sets `accessToken`, `refreshToken` and `idToken` to null on create and update, and the test asserts all three columns null after a sign-in, a re-sign-in and a link. This meets the acceptance criterion's intent more strongly; the criterion's wording would change to "not persisted" (lead's call, no user cost).
If the ruling keeps access and refresh tokens: `encryptOAuthTokens: true` pinned; the test reads the raw column and shows it is not the plaintext and does not decrypt without `AUTH_SECRET`; `idToken` null on create and on update (both hooks already exist; the update path is where BetterAuth writes `idToken` on re-sign-in, so test a second sign-in). Rotation follows the auth secret's versioned path (§6).
Wrong build passes: checking only the first sign-in; checking that the column "is not null".

**O11. The second step on a provider sign-in, and the held redirect (F4).**
Stops: a provider becoming a way round the second step (C-03).
Test per provider: an enrolled TOTP user and an enrolled passkey-only user each get a 302 to `/sign-in/second-step` (with `?with=code` for TOTP), no session cookie, the hold cookie only; an owner or manager not yet enrolled lands on the gate (`/settings/second-step`) and reaches no shared-entity data; `trustDevice` stays refused. `HELD_REDIRECT_GET` includes `/callback/:id`. Every refusal on the callback, including the `42501` at commit, answers a 302 to one fixed page, never JSON (token condition 5 sets the byte-identical rule).
Wrong build passes: testing the hold by `fetch` with a JSON body instead of a GET navigation.

**O12. Timeout on every IdP call (R-24, F3).**
Stops: a slow or stalled IdP (or a network fault) holding a pool connection and a transaction.
Test: one deadline per callback, at most 10 s across the token exchange, `/user` and `/user/emails`, shorter than `idle_in_transaction_session_timeout` (15 s); applied to BetterAuth's own fetch (a dispatcher or wrapped `fetch` for the auth process), not only to `github.ts`. A mock IdP that accepts and never answers: the callback answers the refusal within the deadline plus 1 s, writes nothing, and the pool connection is back (pool idle count measured). `redirect: 'error'` stays.
Wrong build passes: a timeout on `githubUserInfo` only (the token exchange still hangs); a stall test that answers headers then stalls the body without a body timeout.

**O13. Rate limits and the allowlist for every new route (F2).**
Stops: unauthenticated writes and probing at volume.
Test: `/sign-in/social` and `/link-social` join `LIMITED` (5 a minute per IP and path); `/callback/*` stays (each provider its own bucket). The hand-entered code route (token condition 6) is limited and classified. Every route added by this loop is in `AUTH_ROUTES` (web routes too, if any: the signed-out guard). The dist enumeration and the "every endpoint classified" test stay green with the providers configured, so the enumeration runs on the configured instance, not the provider-less one.
Wrong build passes: the enumeration built from `authOptions` without `google`/`github` (no provider routes to classify).

**O14. The edge.**
Stops: a CSP or proxy change widened beyond need; tokens and codes in logs.
CSP: no change. The buttons stay `fetch` then `location.assign` (a top-level navigation, outside CSP). If the design moves to a form POST that 302s to the provider, `form-action` would need the two authorize hosts; that is a change for my review, not the build's. No provider host in `connect-src` or `img-src` (avatars are stripped).
Caddy: no change. The log filter already drops the query under `/api/auth/` (code, state); a test sends a callback with `code` and `state` and shows neither in the access log. Staging's basic auth stays in front of `/api/auth/callback/*`; the staging proof runs in a browser that has passed it. `Referrer-Policy` on `/sign-up` stays `no-referrer`.
Wrong build passes: a log test on a non-auth path.

**O15. The home box and an unconfigured provider.**
Stops: a half-configured or unreachable provider exposing routes or confusing users; OAuth in private-CA mode.
Test: config refuses start, in every `APP_ENV`, when a provider has a client id and no secret file or the reverse, and when any provider is configured with `TLS_MODE=private-ca`. With no provider configured, the buttons do not render, `/sign-in/social` for either id answers the same 404 as an unlisted path, and `/callback/google` 404s. In private-CA mode the OAuth routes 404 (already `realDomainOnly`; pin with a provider configured to show the refusal is the mode, not the absence).
Wrong build passes: testing private-CA mode with no provider configured.

**O16. Client secrets on the box.**
Stops: a client secret in the environment, a log, an image or another service.
Test: the secret is read only from `OAUTH_GOOGLE_SECRET_FILE` / `OAUTH_GITHUB_SECRET_FILE` (auth only, already registered); the plain names BetterAuth or a habit would use (`GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_SECRET`) refuse start; the compose lint's secret matrix refuses either mount on any service but `auth`; `provision-check` knows both as optional. The client id is not secret and may be a plain variable (auth only, unless web needs it to show the buttons, in which case web gets a boolean, not the id). BetterAuth's own logger (`logger.error("GitHub OAuth token exchange failed:", data)`) goes through our logger or is silenced; a run of the provider test suite with the log captured contains no client secret, authorization code, `state`, access token or invitation token.
Wrong build passes: a log scan on the happy path only (the leak is on the error path).

## For the lead

- O10 recommends not storing provider tokens at all, which changes the wording of acceptance criterion 4 ("stored encrypted" to "not persisted"). No user cost; I recommend it.
- O7 adds a mailed notice on link and unlink. It is not in the acceptance criteria; it is the control for "a linked provider survives a password reset".
- No risk is accepted in this file.

## The refusal wording (ux-designer-88's rules A–D)

A to D break no condition. Three limits on them:

- **B only for a live token.** The "Google didn't confirm the address" message is shown only when the token names a live invitation and the IdP's email differs or is unverified. A token that is malformed, used, expired or revoked gets the same answer as D (or A on the callback), so B never tells anyone more than holding a live token already does. The reason is chosen server-side; the redirect carries a fixed reason code, never an address, a token or the IdP's email.
- **C sends only the token.** The pasted link is parsed in the page; only the extracted token leaves it, by POST body or the flow cookie (token condition 4), never in a URL. The field is `autocomplete="off"` and is cleared after the submit; the server does the canonical check regardless of what the page extracted.
- **A covers every account-state case.** An address with a password account, with an account linked only to the other provider, or with no account at all gets the same A, byte-identical (token condition 5, O5).

## O17. Password length (ruled)

**Ruling.** The minimum is **12**, enforced by the sign-in service in this loop: `emailAndPassword.minPasswordLength: 12` and `maxPasswordLength: 128`, both set explicitly in `options.ts` (the library defaults are 8 and 128). It applies on every path that sets a password: `/sign-up/email`, `/reset-password` and `/change-password`. No composition rules (no "one digit, one symbol"); no forced expiry. The page's `minlength="12"` and the DESIGN copy "At least 12 characters" match it, but the server is the control. Length is counted as the library counts it (UTF-16 code units, the same as the browser's `minlength`), so the page and the server agree.

**Stops.** Online guessing beyond what the C-04 limit (5 a minute per IP and path) slows, and offline cracking of a leaked hash: 8 characters is within reach of a stolen-hash attack, 12 is not for a random-ish password. No real user exists yet, so raising it now costs nobody a reset.

**Test.** On each of the three paths: 11 characters is refused with `PASSWORD_TOO_SHORT` and writes nothing (no user, no account row, the reset token not spent, the old password still valid); 12 is accepted; 129 is refused with `PASSWORD_TOO_LONG`. `options.test.ts` pins both numbers. Each refusal shown red with the option removed.

**Wrong build passes.** A test of the page's `minlength` only; a test of sign-up only (reset and change keep the default 8); a refusal test that does not check the reset token survives.

**Not ruled here.** A breached-password check (BetterAuth's `haveIBeenPwned` plugin sends a hash prefix to an outside service on every password set); it is a separate decision with a privacy and availability cost, not part of this loop. Existing staging test accounts with shorter passwords still sign in; the minimum applies when a password is set.
