# POLY-88 — seceng review of the gate-1 ruling

Reviewed: `ruling.md` @ 0d73d8dd (ruling 54e49b13 + A1) against `seceng-conditions-token.md` (S1–S10) and `seceng-conditions.md` (O1–O17) @ 109695be, and DECISIONS 2026-11-28 (O10, O7) @ 840d198a.

## Verdict

**Blocks the build until an addendum carries B1–B3.** Each is a one-paragraph change; none reopens the design. The test additions (T1–T9) go in the same addendum so qa writes them at tests-red. The rest of the ruling is sound and I do not need a second design round if A2 carries this list as written.

## Blocking

- **B1 (high). R7 and verdict item 4 contradict the lead's O10 decision.** The ruling keeps `encryptOAuthTokens` and asserts the tokens "decrypt to the stand-in's values". Decided @ 840d198a: no access, refresh or ID token is stored. Must change: the account hook sets `accessToken`, `refreshToken` and `idToken` to null on create and update; verdict 4 asserts all three columns NULL after a sign-up, a later sign-in and a link, with a stand-in that sends all three; `encryptOAuthTokens: true` may stay as a second line (harmless), but the test is the null columns. Criterion 4 is re-worded to "not persisted".
- **B2 (medium). O7 is missing.** In scope by the lead's decision: linking and unlinking a provider each mail the account's address. Must change: the database writes the notice into `app.mail_outbox` and an `audit_event` in the same transaction as an `account` insert or delete whose `provider_id` is not `credential`, on every path (a trigger, as the C-03 notices are). Fixed text naming only "Google" or "GitHub". Test: link and unlink each leave one outbox row and one audit row; a refused link leaves none; a sign-up through a provider (the first account row of a new user) sends no link notice. This needs a migration path and the `packages/db` files in R10 (backend).
- **B3 (low, but ruled). O17 is missing.** `emailAndPassword.minPasswordLength: 12` and `maxPasswordLength: 128` set explicitly in `options.ts`; pinned in `options.test.ts`; on `/sign-up/email`, `/reset-password` and `/change-password`, 11 refused (nothing written, reset token not spent), 12 accepted, 129 refused.

## Conditions, one by one

| Condition | Status | Where / what is missing |
|---|---|---|
| S1 null token refused in the DB | met | R1; verdict 7 |
| S2 token and verified email both | met | R2 (boolean `emailVerified`), verdict 8 |
| S3 one row per token | met | R2, verdict 8 |
| S4 carrying the token | met | R3 option (b); verdict 9; residue ruled below |
| S5 no oracle | met | R4, verdict 2 |
| S6 hand-entered code | met | R6: no new route; both routes limited |
| S7 bootstrap | met | R4, verdict 8 |
| S8 magic link | met | R2 |
| S9 linking claims nothing | met | R7, verdict 5 |
| S10 no attach to an existing account | met | R7 (implicit linking off) |
| O1 PKCE and state | test missing | T1 |
| O2 redirect URI | partly | R13 registers the exact URI; T2 |
| O3 open redirect | partly | R3 closes the body; the success `callbackURL` is still the page's. T3 |
| O4 mix-up | not met | T4 (low) |
| O5 implicit linking off | config met, test missing | R7 pins it; T5 is the test that would have caught F1 |
| O6 link CSRF and session | partly | verdict 5; T6 |
| O7 link/unlink notice | **not met** | B2 |
| O8 unlinking | met | A1 (`allowUnlinkingAll` absent, last-account test), step-up |
| O9 C-05 per provider | met, one case added | R7, verdict 6; T7 |
| O10 tokens at rest | **contradicted** | B1 |
| O11 held sign-in | met, one case added | R4, R5; T8 |
| O12 deadline | met | R8 (4 s per call; the idle stretch is at most 12 s against the 15 s limit). Residue ruled below |
| O13 rate limits, allowlist | partly | `/sign-in/social` joins `LIMITED`; T9 |
| O14 edge | met | R13; no CSP or Caddy change. Log case in T9 |
| O15 home box | met, changed | R9 drops providers in private-CA mode instead of refusing to start. I accept that form: the routes are `realDomainOnly` as well, so the mode is enforced twice. Test with a provider configured in private-CA mode: routes 404, no buttons |
| O16 secrets | partly | R9 file-only, web mounts no secret. T9 |
| O17 password length | **not met** | B3 |

## Test additions for A2 (qa writes them at tests-red)

- **T1 (O1).** The authorize URL carries `code_challenge` and `code_challenge_method=S256` for both providers, and the token request the matching verifier. A callback with a valid `state` but no `state` cookie, a replayed `state`, and an expired one each answer `provider` (R4) with no rows.
- **T2 (O2).** `redirect_uri` equals `<PUBLIC_ORIGIN>/api/auth/callback/<id>` with a forged `Host` and `X-Forwarded-Host` on the request; `/api/auth/callback/github/x` answers 404.
- **T3 (O3).** `/sign-in/social` and `/link-social` refuse (`invalid_redirect`) each of: `//evil.example`, `/\evil.example`, `/\t/evil.example` (a literal tab), `/%09/evil.example`, `https:evil.example`, `javascript:alert(1)`, an absolute URL with our host on another port. `ourOrigin` resolves with `new URL(value, origin)` and compares origins; a leading `/` check alone fails on the tab case, because the URL parser drops tab and newline.
- **T4 (O4).** `/sign-in/social` adds the provider id to `serverContext` next to the hash; the callback refuses a state whose provider is not `:id` (`provider` class). Test: a Google-started state finished at `/callback/github`.
- **T5 (O5, the F1 test).** An existing user whose `email_verified` is **true** (created through Google), with no GitHub account row; a GitHub callback for the same verified address with no session answers `invite_only` and adds no account row and no session. Red with `disableImplicitLinking` removed. A test with an unverified local user does not count: `requireLocalEmailVerified` refuses it anyway.
- **T6 (O6).** A link callback after the starting session was revoked is refused; an identity already linked to another user is refused; a cross-origin `POST /link-social` is refused. Each leaves no account row.
- **T7 (O9).** Google with `email_verified` absent is refused; GitHub with `/user/emails` erroring is refused.
- **T8 (O11).** An owner or manager with no second step enrolled, signing in by a provider, lands on the gate (`/settings/second-step`) and the next page request reaches no shared-entity data. A callback in a browser that already holds a session but carries a sign-in (not link) state creates no user and answers per R4.
- **T9 (O13, O14, O16).** `/link-social` joins `LIMITED`. The "every endpoint classified" test and the dist enumeration run on an instance built with both providers configured. A run of the provider tests with BetterAuth's logger and ours captured, including the failed-exchange and refused paths, contains no client secret, authorization code, `state` value, provider token or invitation token. Setting the plain `GOOGLE_CLIENT_SECRET` or `GITHUB_CLIENT_SECRET` in auth's environment refuses start (the secret-looking rule; show it covers these names).

## The two residues

- **R3, the hash in the state row for up to 10 minutes.** No added reach, so I record no risk. The same SHA-256 is already at rest in `invitation.token_hash` for the life of the invitation, so a database or backup reader gains nothing. The hash claims only through the definers, which only `poly_auth` calls, and a compromised sign-in service already sees every plaintext token in the request bodies it serves (R-2). Condition: the row is deleted on success and on refusal (R3, verdict 9), and the delete is rate-limited with the callback.
- **R8, the token exchange not aborted at the deadline.** This is an engineering follow-up, not a security risk. The pool connection is released by the rollback. The latency belongs to Google or GitHub, which no attacker controls, and each started flow needs a fresh `state` behind the 5-a-minute limit. Follow-up 4 stands as filed.

Both are stated for the lead in case either should be a risk row; I recommend neither.

## Other notes (no change needed)

- R9 mounts the client ids into web. A client id is public; web still holds no secret. Accepted.
- R13 is sound: the callback is the browser's own navigation and carries its cached basic-auth credentials.
- A1: `/list-accounts` returns no token columns in 1.7.18 (and, after B1, there are none to return).

## Review of the re-issued ruling @ f353842c

**Verdict: nothing blocks the build.** B1 (R7 `accountDropTokens`, verdict 4), B2 (R1 trigger, verdict 5) and B3 (R7, verdict 12) are carried, and so are T1–T9 (R3, R4, R5, R8, R9, R12 and the verdict list). The ten token conditions stay met. The five items put to me:

1. **`app.invitation_live(bytea)`: approved, with these conditions.** What it reveals: to someone who holds a token and finishes a real IdP round trip (5 a minute per IP), whether that token is live. It gives no address. A 32-byte token cannot be guessed, and a holder of a live token learns nothing they could use without the invited address. Conditions: `STABLE`, `SECURITY DEFINER`, `search_path = ''`, EXECUTE to poly_auth only and revoked from PUBLIC; it returns false for null and never raises. It is called only by R4's mapping, after the rollback, with the hash read from the server-set state, never from a request value. pgTAP: true for a live row; false for claimed, revoked, expired, unknown and null; poly_app, poly_operator and PUBLIC are refused EXECUTE. Each is shown red against a body that returns true.
2. **The hash in the state row: no added reach, as ruled above.** The same SHA-256 is already at rest in `invitation.token_hash`. Reading the row back for R4 and deleting it after the rollback is fine; the delete stays behind the callback's limit.
3. **One 10 s deadline through an `AsyncLocalStorage`-scoped fetch wrapper: approved.** It replaces my R8 residue, because the token exchange is now really aborted. Conditions: the wrapper is installed once and refuses a second install; it composes the scope's signal into both an `init.signal` and a `Request` argument's own signal; a fetch outside a scope is untouched (test: the mailer's fetch while a callback scope is open in another request); `timeout` is decided by the scope's `signal.aborted`, never by matching an error message. The idle stretch is at most 10 s, under the 15 s limit.
4. **`none` files and the full O15 refusal: approved.** `half_configured` catches a real id with a `none` secret and the reverse. Web applies the same private-CA rule as auth (no provider on in private-CA mode), so the buttons cannot show where the routes 404.
5. **Web holds the public client id: accepted; I withdraw the boolean preference.** The id is in every authorize URL, so web code execution gains nothing from it. Web still mounts no secret, and the compose lint refuses a `_secret` mount on web.

**Non-blocking notes for the build (no re-issue needed):**
- R3's fallback ("require them to equal these constants") contradicts the closed body, which refuses `callbackURL`. Either form is safe. The builder measures first and the code keeps exactly one of the two. A test pins the one kept.
- A callback that arrives with a session but a sign-in (not link) state goes to `/settings?link=refused` and writes no user. One test.
- The O7 trigger fires on INSERT and DELETE only, so a re-sign-in sends no notice. A test shows that a second sign-in writes no outbox row.

### Delta table: f353842c against B1–B3 and T1–T9

| Item | Status | Where in f353842c |
|---|---|---|
| B1 tokens not persisted | met | R7 `accountDropTokens`; verdict 4 |
| B2 link/unlink notice from the DB | met | R1 trigger; R12; verdict 5 |
| B3 password 12–128 on three paths | met | R7; verdict 12 |
| T1 PKCE, state cookie, replay, expiry | met | R3 "Login CSRF and replay" |
| T2 `redirect_uri`, forged Host, `/callback/github/x` | met | R3; verdict 9 |
| T3 open redirect, tab case | met | R3: the targets are server-set and `callbackURL` is a refused key; `ourOrigin` uses `new URL` |
| T4 provider mix-up | met | R3, R4; verdict 8 |
| T5 implicit linking, verified local user | met | verdict 5; assertion table |
| T6 revoked session, already linked, cross-origin link | met for the first two | R4. Cross-origin `POST /link-social`: the hook's origin check covers it; **missing as a named test** |
| T7 Google absent, GitHub error | met | R7; verdict 6 |
| T8 unenrolled owner/manager; session + sign-in state | first met (R5); **second missing** | — |
| T9 `/link-social` limit, configured enumeration, log scan, plain names | met | R3, R9, R12; verdicts 11–12 |
| L3 web holds the public client id | **ruled: accepted** | see item 5 above |

### Ruling: the "use the invited address" page — form (b)

**(b) stands, with the conditions in item 1 above.** One correction to the premise: a live token alone does not claim by password, because the definer matches the token *and* the invited email. So (b) tells a token holder one new fact: the token is live. It does not tell them the address. That fact is worth nothing without the address. A guessed token is out of reach (32 bytes). The usual holder of a live token is the invitee, who picked the wrong Google account, and (b) tells them how to fix it, while (a) would send them away puzzled. I rule (b).

Conditions on `invitation_live` (binding; the addendum states them):
- **Caller.** EXECUTE to poly_auth only, revoked from PUBLIC; listed in `definers.json`. The only call site is R4's mapping in `handler.ts`, after the rollback of a failed callback, with the hash read from the server-set `serverContext`. A test asserts no other file calls `invitationLive`.
- **Reach.** It is reached only through a completed IdP round trip on `/callback/:id`. That path is limited to 5 a minute per IP and path (C-04). It has no route of its own, and no request value goes into it.
- **Return.** A boolean only. It takes no email, and it never says which entity, role, inviter, address or expiry. It returns false for null and never raises. `STABLE`, `SECURITY DEFINER`, `search_path = ''`.
- **Page.** `/sign-up?error=address&provider=<p>` shows neither address and carries no token. A dead token with a mismatch gives `invite_only` (verdict 2).
- **pgTAP.** It is true only for a live row: false for claimed, revoked, expired, unknown and null. poly_app, poly_operator and PUBLIC are refused. Each test is red against a body that returns true.

### What the addendum must add (exactly this list)

1. The `invitation_live` conditions above, as written.
2. R8 wrapper conditions: installed once (a second install throws); the scope's signal is composed into both an `init.signal` and a `Request` argument's signal; a fetch outside a scope is untouched (test it with a concurrent request); `timeout` is decided by the scope's `signal.aborted`, not by matching an error message.
3. R9: web applies auth's private-CA rule (no provider is on in private-CA mode).
4. R3: one form for the redirect targets. Either the hook sets them, or the client must send exactly the constants. The builder measures, keeps one, and a test pins it. Delete the other sentence.
5. Tests: a cross-origin `POST /link-social` is refused (T6). A callback that carries a session and a sign-in state goes to `/settings?link=refused` and writes no user (T8). A second sign-in with the same provider writes no outbox row (O7 trigger).

Nothing else changes. None of the five blocks the builders starting on R1, R2 and R7.

### A2 @ f4874182

A2 carries the five items at 7b373d70 as written; the earlier A2 text is withdrawn. **The design is cleared for the build.** Next is the build review at a named sha.

### O3: the `/settings` 303 route (architect comment @ 472cc101)

**Approved.** The target is a fixed path and the one value it carries comes from a four-word allowlist, so it is not an open redirect. Four conditions:
- **Exact match.** `link` must appear exactly once, compared case-sensitively after URL decoding. Two `link` parameters, `OK`, `ok%00` or `ok ` are each dropped. The kept value is written back from the allowlist constant, never copied from the request.
- **Signed out.** The signed-in gate answers first, as for any page. If the gate keeps a return path, it is the existing validated `next`, not a new one built here.
- **The page.** `/settings/second-step` maps `link` to fixed text by key and renders nothing for an unknown key. It never echoes the query.
- **Methods.** The route has a `load` and no `actions`, so a POST gets Kit's 405, not a redirect.

Tests (qa), added to the architect's: duplicate `link` dropped; wrong case dropped; signed-out request answered by the gate.

### C1 and M3 (architect comment @ 51e7c844)

**No objection to either.**
- **C1.** A 429 or a 404 on `/callback/:id` does not depend on the address or the invitation, so passing it through keeps S5. Keeping the state row there is right: it expires in 10 minutes, and the delete stays behind the limiter.
- **M3.** Keying the provider class on the request's `error=` is safe because in 1.7.18 `error=` is acted on before any code exchange or user lookup (`api/routes/callback.mjs`: `if (error) redirectOnError(...)` right after `parseState`). An appended `error=` therefore cannot hide an address-dependent outcome. A code not on the M4 list still goes to `invite_only` (fail closed). The rewrite drops the IdP's `error_description`, so none of it reaches the page. One test (qa): a callback with a valid state, a code the stand-in would honour for an invited address, and an extra `error=access_denied` answers `provider`, and the stand-in's token endpoint is never called.

### O3: the decode-once rule (architect comment @ 8ecadcf9)

**No objection.** The value passes only when both the raw value and the value decoded once resolve to our origin, and an undecodable value is refused. That closes all eight O3 cases, and `/a%20b` still passes. A double-encoded `/%252F/evil.example` passes both checks. That is correct only while nothing downstream decodes the target a second time, so one test (qa) pins it: that value is accepted, and the `Location` BetterAuth emits for it is the same string, not decoded. If any layer is found to decode twice, the check moves to a decode-until-stable loop.

### Exemptions in standing pins for `app.invitation_live(bytea)` (qa-engineer-88)

**All three ruled as listed, plus one tightening on (1).** No other widening.
1. **`pgtap/10_session_handle.sql`, the bytea pin.** That pin stops a hash from becoming a way in. `invitation_live` answers a boolean and enters nothing, so it may be exempt, but exempt by signature, not by name, so that a later `invitation_live(bytea, text)` overload or a changed return type trips the pin: `p.oid <> 'app.invitation_live(bytea)'::regprocedure`, beside the existing three names. Add one assertion in the same file: its return type is `boolean` (`prorettype = 'bool'::regtype`) and it is not `SETOF`.
2. **`pgtap/08_poly_auth_grants.sql`.** poly_auth's EXECUTE set goes from 24 to 25 with `app.invitation_live(bytea)` in `want_fn` and in the `routine_privileges` list.
3. **`tests/db/auth-service-grants.test.ts`.** The same one entry in the function list.

Its own pins stay in `pgtap/12` (EXECUTE for poly_auth only; poly_app, poly_operator and PUBLIC refused; the true/false cases red against a body that returns true).

### `app.my_second_step()` returns the caller's own email (architect comment @ b407bb38)

**No objection.** It is the caller's own address, shown on their own signed-in, `no-store` Settings page. Whoever holds the session or runs code in web already acts as that user. Conditions:
- **The re-create keeps the grants.** `DROP` and `CREATE` give a new function EXECUTE to PUBLIC by default, so 0025 runs `REVOKE EXECUTE … FROM PUBLIC` and `GRANT … TO poly_app` again right after the `CREATE`. pgtap/10's "no login role executes a new function it is not listed for" and pgtap/08's poly_auth set must stay green with no change. poly_auth does not gain it.
- **The email comes from `public."user"` for `v_uid` only,** after the existing guards. It is never taken from an argument (the function takes none) or from the session row.
- **Nowhere else.** The email is not logged and not put in a form action's answer. A test asserts it is absent from `+layout` data and from every other page's `__data.json` (as the architect lists).

### Step-up for link and unlink by a user with no second step (DESIGN @ 6b28123d)

**Accepted: a fresh sign-in is sufficient step-up for these two routes, for a user with no second step.** For such a user, Confirm it's you could only ever re-check the first factor. A sign-in within the last 5 minutes is the same proof, and it is the only proof a provider-only user can give. A stolen older session still fails. The O7 notice is the backstop for a stolen fresh one. 5.11's rule stands for everything else.

What the server enforces:
- **Scope.** Only `/link-social` and `/unlink-account`, and only while `user.second_step_at IS NULL`. Every other step-up path (`/change-email`, `/revoke-other-sessions`, `/passkey/delete-passkey`, `/two-factor/disable`, `/two-factor/generate-backup-codes`) keeps `requireRecentAuth()` unchanged. A user who has a second step uses Confirm it's you on these two routes too.
- **Where it is checked.** A database function next to `app.step_up_fresh()` (for example `app.fresh_sign_in()`), with the same owner, `search_path = ''`, EXECUTE to poly_auth only. It reads the marker's session, so it runs on the request's transaction or not at all. It is true only when the user has no `second_step_at` and `session.created_at` falls in `(now() - 300 s, now()]` by the database's clock. A `created_at` in the future is refused. `step_up_fresh()` itself is not widened.
- **Hook.** The route-policy hook calls `requireRecentAuth()` first, and for these two paths only, falls back to `app.fresh_sign_in()`. Either passing admits the request; otherwise it answers the same 403 `step_up_required`.

Tests (qa), each red against a build that widens the exception or drops the window:
1. No second step, session 1 minute old: link and unlink (not the last account) succeed, and each writes the O7 notice.
2. No second step, session 6 minutes old: both answer 403 `step_up_required`, and no account row is added or removed.
3. A `created_at` set in the future: refused.
4. A user with a second step, session 1 minute old, no step-up stamp: link answers 403.
5. No second step, session 1 minute old: `/change-email`, `/revoke-other-sessions` and `/two-factor/generate-backup-codes` still answer 403.
6. BetterAuth's daily refresh (`updateAge`) leaves `session.created_at` unchanged, so a refresh cannot make an old session fresh.
7. The new function: poly_app, poly_operator and PUBLIC are refused EXECUTE. The pgtap/08 count and the auth-service-grants list each gain this one entry. That is an exemption I rule here, and there is no other.

### Exemption: web mounts the two client ids (`tests/infra/auth-service.test.ts`)

**Approved as proposed, matched exactly.** In `staging.yml` and `prod.yml` only, `web` may mount the source `oauth_google_client_id__web` at the target `oauth_google_client_id`, and the source `oauth_github_client_id__web` at the target `oauth_github_client_id`. The pin compares the whole source and target strings for equality, not with a prefix or a regex. Everything else under `/auth_secret|oauth_|db_password_auth/` on a non-auth service stays refused. Tests: `web` mounting any `oauth_*_secret` fails; `worker` (or any service other than auth and web) mounting a `_client_id` fails; `web` mounting a client id under any other target name fails.

**Correction to two earlier entries.** qa reports that `tests/db/auth-service-grants.test.ts` needs no change. So item 3 of the `invitation_live` exemptions is withdrawn, as is the "auth-service-grants list" half of test 7 in the fresh-sign-in ruling. The pgtap/08 count and the pgtap/10 signature exemption stand, and so does the pgtap/08 entry for `app.fresh_sign_in()`.

**The environment twin is approved too.** On `web` only, `OAUTH_GOOGLE_CLIENT_ID_FILE` may be set to `/run/secrets/oauth_google_client_id`, and `OAUTH_GITHUB_CLIENT_ID_FILE` to `/run/secrets/oauth_github_client_id`. Both the name and the path are compared exactly. Any `_SECRET_FILE`, any other `OAUTH_` name, or either name with another path on `web` stays refused, and so does any of them on another non-auth service. One test for each refusal class.

### Three standing pins red on the built code (qa-engineer-88)

**All three approved, with one added assertion each.**
1. **`pgtap/12` #46, the readers of `current_setting('role')`.** Add exactly `app.note_provider_link()`. It uses the same superuser-maintenance idiom as the existing notice triggers in 0013 and 0021: notices are skipped only for a superuser session with no `SET ROLE`, so a restore does not mail every user. Added assertion: a direct superuser insert of a Google account row writes no outbox or audit row, and the same insert after `SET ROLE poly_auth` writes one of each. That shows the skip is the superuser case only.
2. **`session-handle-signin` R5.2/R5.3, the `/callback/:id` case.** The 302 to `/sign-up?error=invite_only&provider=google` is right: R4 sends any code it does not list to invite-only (fail closed), and what R5.2 protects still holds (no cookie, no session row, the handle count unchanged). Added assertion: the `session_handle_missing` log event still fires on this path, so the rewrite does not hide the fault. Every other path keeps `>= 500`.
3. **`auth-route-policy`, the synthetic control.** Assert 404 from the hookless `handleAuthRequest` on `/callback/qa-bump`. The handler now refuses an unconfigured provider id before BetterAuth: a second line, and stricter. The proof that the hook alone refuses stays on the hookless `auth.handler`, which reaches the route, and the same request with the hook answers 404. Added assertion: `/callback/google`, with google configured, is not 404 from the hookless `handleAuthRequest`, so the 404 is the provider check and not a blanket refusal.

### `tldts` and `tldts-core` in web's bundle list (frontend-lead-88)

**Approved: exactly the two lines in `apps/web/bundle-packages.txt`, nothing else.** `tldts` 7.4.5 is already an exact pin of `packages/config` (`check.ts` parses hosts with it), and `tldts-core` is its only dependency. Web's process already ran it from `node_modules`; bundling changes where the code comes from, not what runs. Condition: the import stays in a `.server.ts` module, so Kit keeps it out of the browser. One assertion (qa or the guard itself): no file under the client output (`.svelte-kit/output/client`, or the adapter's `build/client`) contains `tldts`. Page data carries only the provider names, never the config object.

## Build review @ c55ba249 (backend)

Read on the real code: `packages/auth` (route-policy, handler, user-hooks, google, github, provider-deadline, recent-auth, options), `packages/db/migrations/0025_provider_sign_in.sql`, `packages/config` (check, registry), `apps/auth/src/main.ts`, `packages/mail/src/templates.ts`, the worker's render, INFRA §8.14, and the `tests/db/provider-*` suites by name and red-if. The web pages are not in this review.

**Verdict: three fixes before the verdict (V1–V3). None stops the web work.** Everything else listed in both condition files, the ruling @ f4874182 and the later sections of this file is built as ruled, and each has a named test with a red-if.

### V1 (medium) — ruling item (1): an UPDATE moves an identity without a notice

poly_auth holds full UPDATE on `public.account` (0014). `account_81_provider_link` fires on INSERT and DELETE only. So `UPDATE account SET user_id = <victim>` moves a Google or GitHub identity onto another user with no notice and no audit row, and `provider_id` can be rewritten the same way. The reach is a compromised or buggy sign-in service (R-2). O7's condition was "on every path", and the notice design (C-03) is the database's word against poly_auth. **Must change:** in 0025, a `BEFORE UPDATE` trigger on `public.account` that refuses (42501) any change of `user_id`, `provider_id` or `account_id`, on every row. This is a refusal, not another notice: BetterAuth never changes these columns. Its update paths write `providerId` back with the same value, so they are unaffected. Tests: as poly_auth, each of the three changes is refused and leaves the row; a re-sign-in and a link's token update still pass; the definer allowlist and pgtap/12's role-reader pin are unaffected, or ruled if it uses the superuser idiom.

### V2 (low) — limit A in the live-token branch

`callbackFailure` shows `address` only for `invitation_required` and `unable_to_get_user_info`. With a live token and an IdP address X that is not the invited one, the answer is:
- `invite_only` when X already has an account (the library's `account_not_linked`);
- `address` when X has none.

So whoever holds a live token, and controls X at Google or GitHub, learns whether X has an account here. The T5 test pins the `invite_only` half (`provider-callback.test.ts:156`). **Must change:** `ADDRESS_CODES` gains `account_not_linked`, so with a live token every address-dependent refusal answers `address`, whatever the account state. T5's live-token line expects `address`, and one added pair shows a live token with X holding an account and with X holding none give byte-identical answers. With no token, nothing changes (still invite-only throughout). The unknown-code fail-closed test stays as it is.

### V3 (medium) — ruling item (2): INFRA §8.14's check steps do not gate the next step

The order is right. The timer is stopped first; `install.sh` brings the new `provision.sh` and lifts the guard; provision writes the `none` files before any deploy can run. But nothing stops the operator going on after a failure:
- The wait is "wait until it prints inactive", read by eye.
- The only stop named is "after a FAIL H6".
- Nothing is checked after the restart that turns the providers on.

**Must change (doc, backend-lead):**
- (a) The wait becomes a loop that ends only when the service is inactive, for example `while systemctl is-active --quiet polycarpic-deploy@staging.service; do sleep 5; done`.
- (b) `sudo polycarpic-ops provision-check && sudo systemctl start polycarpic-deploy@staging.timer`, with the rule "any FAIL line or non-zero exit: stop, the timer stays stopped", not only H6.
- (c) After the restart, `polycarpic-ops status --staging` must show auth and web healthy. If auth refuses (`half_configured`, or `mismatch` in private-CA), set the provider's two names to `none` and restart.
- (d) backend-lead confirms by a code read, and the runbook says it in one line: `install.sh` starts no deploy itself.

Each check named in (b) and (c) has a test showing it fails: provision-check on a missing `none` file, and config on `half_configured`. Both exist (`packages/config/src/providers.test.ts`, the provision-check tests); the runbook cites them.

### Ruling item (3)

`tldts` and `tldts-core` in web's bundle list: approved above (@ 9e4f964c), server-only, with the client-output assertion.

### Checked and met (no change)

- S1–S10: 0025 refuses a null hash in both definers; `proofFor` takes the hash by route; the callback needs `emailVerified === true`; one row per token; bootstrap with and without a token.
- O1, O2, O4: PKCE, state cookie, replay, expiry; `redirect_uri` from the public origin; `/callback/github/x` 404; the provider mismatch is checked inside the library, behind the limiter.
- O3: the bodies are closed and the targets server-set; `ourOrigin` checks both the raw and the decoded-once value; the double-encoded test.
- O5, O6, O8: `accountLinking` is pinned as ruled, with T5 on a verified local user; the link refusals; the last account is kept.
- O7: the trigger, fixed text, no provider address; no notice on a sign-up; one per link and unlink. V1 adds the UPDATE refusal.
- O9: `google.ts` takes only `email_verified === true`; the GitHub primary-verified rule; exact scopes.
- O10: `accountDropTokens` on create and update; tests read NULL after a sign-up, a re-sign-in and a link.
- O11: the held 302s per provider.
- O12: the ALS wrapper, installed once, composing both signal forms; `timeout` only from the scope's signal; 9–11 s tests on each hanging call.
- O13: LIMITED has `/sign-in/social`, `/link-social` and `/unlink-account`.
- O15, O16: `none` and `half_configured`; the private-CA refusal for auth and web; the plain names refused; the library logger drops its text and data; the log-scan test.
- O17: 12 and 128 on all three paths.
- `invitation_live`: STABLE, definer, `search_path=''`, poly_auth only; called once, after the rollback, from the state's hash.
- `fresh_sign_in`: poly_auth only, a 300 s window on the database clock, refused for a future `created_at`, `second_step_at` null; it serves the two routes only.
- `my_second_step`: re-revoked from PUBLIC after the re-create.

### Delta read @ cbda18b9 (V1–V3)

- **V1 met.** `account_11_identity_fixed` (`BEFORE UPDATE`, `app.refuse_account_move()`) refuses a change of `user_id`, `provider_id` or `account_id` with 42501, on every row and with no superuser exemption (as L2 has it for the founder rules). The function must be revoked from PUBLIC like every other new function, or pgtap/10's "no login role executes a new function it is not listed for" goes red; that is not an exemption. qa's tests are owed: each of the three changes refused as poly_auth, and a re-sign-in and a link's update still pass.
- **V2 met.** `ADDRESS_CODES` includes `account_not_linked`. Owed: T5's live-token line expects `address`, plus the byte-identical pair.
- **V3, the three differences, ruled:**
  - (b) **Accepted: the gate starts the timer on exit 0 or 3.** It is sound because exit 3 cannot hide a failure: the summary tests `n_fail` before `n_wait` (`provision-check.sh`, the summary block), so any FAIL is exit 1. The prose "a WAIT naming staging is also a stop" stays as the operator's second look.
  - **The missing-file FAIL in H6 is a real fix.** My V3 text assumed a check that did not exist. It needs its red test (qa): H6 with one `oauth_*` file absent prints FAIL H6 and exits 1. The runbook's citation of `tests/infra/provision/host.test.ts` is true only once that test is in, and the verdict checks it.
  - (c) **Accepted:** `status` with no flag, reading the `app staging` line. The check after the restart (`auth: healthy`, `web: healthy`, exit 0) meets (c).
  - (d) **Accepted** as confirmed: install.sh runs no systemctl.

Nothing else is open on the backend. The three owed tests (V1, V2, and the H6 red test) are qa's, and they gate the verdict, not the web work.

## Web review @ cc27b19a

Read: `apps/web/src/routes/{sign-in,sign-up,settings}/**` (the pages and their loads), `apps/web/src/lib/auth/**`.

**Verdict: one fix (W1); everything else meets the conditions.**

### W1 (medium, functional on a security path) — "Sign in again" cannot work for a provider-only user

`ProviderSettings.svelte` answers a `step_up_required` for a user with no second step by linking to `/sign-in?next=/settings/second-step`, in the same browser and with the session still live. A provider sign-in that finishes in a browser holding a session is refused by design (T8: `session_present`, to `/settings?link=refused`, nothing signed in). So the provider-only user, the case the fresh-sign-in ruling exists for, can never get a fresh session this way, and gets "link refused" instead. A password user can sign in on top, but that leaves the old session live beside the new one. **Must change:** "Sign in again" first ends this session (`POST /api/auth/sign-out`, then `location.assign('/sign-in?next=%2Fsettings%2Fsecond-step')`), for both kinds of user. Test (e2e): a provider-only user with a 6-minute-old session clicks Link, gets "Sign in again", signs in with the provider, lands on `/settings/second-step` and links; the old session row is gone.

### Met

- **O3 and the `/settings` 303.** `settingsTarget` keeps `link` only when it appears exactly once and equals a list value. It writes the list's value, drops every other key, and has a load with no actions. The gate in `hooks.server.ts` runs before the load. `signInNotice` and `signUpNotice` pick `error` and `provider` from fixed lists and render text by key; nothing from the query reaches the page. No `{@html}` anywhere in these files.
- **The token on Sign up.** It is read once in `onMount` and stripped by `replaceState` before `ready` enables any button. Page data carries `held`, a boolean, never the token. `no-referrer` and `no-store` are set by the load. The typed code goes through `extractInvitationCode` (the code, or a pasted link's `invitation` value). Only that value is sent, in the body, and the field is cleared after a provider send. `autocomplete="off"`.
- **The refusal wording (limits A–C).** `address` shows neither address. `invite_only` says the sign-in has no account here, with one text for every account state. A dead or typed wrong code is one inline message.
- **O6, O8 on the page.** Link and unlink go to the service's step-up routes. The page decides nothing the server does not refuse: the last account, `step_up_required` and 429 are all the server's answers.
- **O14.** The provider buttons follow the `url` the service returns, by `location.assign` (a navigation, outside CSP). There is no form POST to a provider host and no CSP change.
- **O15.** With no provider on, no buttons render (`NoProviders`). In private-CA mode the list is empty, because config refuses a provider there. `localHost` is the page's own host name, already in the address bar. This is fine, as frontend-lead-88 noted.
- **tldts.** It is imported only from `providers.server.ts`, and the client-output assertion is owed by qa as ruled.

### W1 delta @ d193eb22

**Met.** "Sign in again" posts `/sign-out`, and only on success goes to the fixed `/sign-in?next=%2Fsettings%2Fsecond-step`; on failure the page stays. Landing on `/` rather than Settings after a provider sign-in is accepted. The security point of W1 is that the user gets a fresh session and the old one ends, and both hold. Keeping `next` through a provider sign-in stays the ruling's follow-up 3. The e2e test reads accordingly: a provider-only user with a 6-minute-old session gets "Sign in again", signs in with the provider, lands on `/`, opens Settings and links within 5 minutes, and the old session row is gone.

### qa's gate record (88c7e99d): the tldts assertion and the tests never seen red

- **tldts: re-ruled as qa has it.** My wording ("no client file contains `tldts`") could not fail, because minified code keeps no package name. The assertion is now: no client output file contains `domainWithoutSuffix` or `allowPrivateDomains`, each with a server-side control that does contain it. Mutant T1 (a client import) is killed. Accepted.
- **D1 equivalent: accepted.** With the NULL raise removed, `token_hash = NULL` matches no row and raises the same `invitation_required`. D1b, the 0023 branch restored, is killed.
- **Tests never seen red.** PKCE S256 and `redirect_uri` under a forged Host are accepted as they are: they pin library behaviour that no option of ours turns off, and they are there to fail on a library upgrade. Three others guard code of ours, and each must be shown red once before the verdict, with a one-line mutant:
  1. `/callback/github/x` 404: widen the template matcher (`[^/]+` to `.+` in `route-policy.ts`).
  2. The double-encoded redirect: decode the value twice in `ourOrigin`.
  3. The e2e private-CA line: render the provider buttons whatever `providers` holds.
  The compose-lint rows are accepted as they are: each is a mutation of the baseline fixture.

### Gate @ 5ffb505f

N1–N3 are shown red (N1 on the matcher assertion; the older route test passes the widened matcher because the handler refuses the id too). Moving the expired-hold e2e test to the run-alone project changes no assertion; accepted. **Nothing from seceng is open: the security gate is clear for the verdict.**
