---
id: POLY-88
title: Sign-in providers: Google, GitHub
status: done
milestone: POLY-M1
parent: null
blocked_by: [POLY-87]
assignee: backend-lead
paths: [packages/**, apps/**, tests/**, process/cairn/issues/POLY-88.md, process/cairn/reviews/POLY-88/**, docs/ARCH/**, docs/SECURITY/**, docs/INFRA/**, docs/PRD/**, docs/DESIGN/**, layers.json, eslint.config.js, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, scripts/layers/**, .github/workflows/**, infra/**, .gitignore]
labels: [auth]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/165
created: 2026-11-08
updated: 2026-11-29
---

Login and Sign up offer Continue with Google and Continue with GitHub beside email and password. Sign in with Apple is deferred to the native iOS milestone (Principal, 2026-11-08) and has its own issue (POLY-122). Providers only authenticate an invited user; they never create an account without an invitation and never skip the second step. Each provider asserts a verified email as SECURITY C-05 pins it.

## Acceptance criteria

- [x] Each of the two buttons completes sign-in for an already-invited email on staging. — observed by the Principal on staging, 2026-11-30 (release bc3dd2d7): a bootstrap invitation claimed by Continue with Google (sign-up, then a later sign-in to the dashboard); GitHub linked from Settings to the same account (one address for both providers), the link notice arrived by mail, and Continue with GitHub then signed in. Before linking, Continue with GitHub answered `/sign-up?error=invite_only&provider=github`, as R4 rules. No automated test: INFRA §8.14.
- [x] A provider sign-in for an email with no invitation creates nothing and shows the invite-only message. — tests/db/provider-callback.test.ts: "no token: an invited address, an unknown one, a password account, a verified account and an account linked only to the other provider get byte-identical answers" (per provider); apps/web/tests/e2e/providers.spec.ts: "a Google sign-in nobody invited lands on “Invitation needed”"
- [x] A provider sign-in by an owner or manager still triggers the second-step prompt. — tests/db/provider-linking.test.ts: "a TOTP user gets a 302 to ?with=code with the two-factor cookie only" and "a passkey-only user gets a 302 to ?with=passkey" (per provider); tests/db/provider-callback.test.ts: "owners and managers are claimed, not seated" (each role lands on set-up, holds no membership, second step required)
- [x] No OAuth access token, refresh token or ID token is persisted. — tests/db/provider-callback.test.ts: "with two live invitations for the address only the named one is claimed" (sign-up) and "a returning user with a linked account signs in with no token and lands on /; a second sign-in stores no provider token"; tests/db/provider-linking.test.ts: "adds the account with no provider token" (all per provider; the three account token columns are NULL)
- [x] Linking a provider to an existing account requires a signed-in session and the same verified email. — tests/db/provider-linking.test.ts: "no session is 401; a session with no fresh step-up is 403 step_up_required; a cross-origin POST is 403 invalid_origin" and "a different address, an unconfirmed address and an identity linked to another user are each refused"; tests/db/provider-callback.test.ts: "T5: a VERIFIED existing user with no account for this provider is never signed in by an email match"
- [x] C-05: Google uses email_verified; GitHub reads /user/emails (primary and verified) with read:user and user:email; a test per provider. — tests/db/provider-callback.test.ts: "google: email_verified false / absent / the string \"false\" / the string \"true\", same address, is refused"; the "github: … is refused" cases (not primary, no entry, /user/emails 404 and 500), "a live token with the address the provider does not confirm answers `address`" (per provider; GitHub's is primary and unverified) and "github: the profile email is never read"; "scopes are exactly openid email profile, with no access_type" and "scopes are exactly read:user user:email"

## Comments

### @team-lead — 2026-11-10

Placed here from the POLY-85 architect ruling (Open 2): the C-76 zone (SOA) test with its log-and-retry on timeout runs at web start, and POLY-85's `check-config` stays offline. POLY-88 is where web's public server first mounts (it also mounts `/api/v1/health` from `apps/web/src/ops/health.ts`, ruling R4), so the startup zone check lands with it. POLY-120 (private-CA mode) inherits it.

### @team-lead — 2026-11-11

From the POLY-86 loop: (1) POLY-85's Open 1 moves here (ruling R11, follow-up 4). (2) Google and GitHub are not wired in apps/web: config has the secret files and no client-id variable (verdict follow-up 10). (3) Once the image serves the app, add a served `/healthz` and a sign-in smoke against the built image; they replace the `createAuth`-only smoke in `image.sh check` (seceng @ db1a712).

### @team-lead — 2026-11-20

From POLY-150 (ruling "Open 1"). A held sign-in that arrives through Google or GitHub answers JSON to a browser navigation. Turn it into a 302 to `/sign-in/second-step?with=code`. The magic-link half of the same gap is on POLY-137.

### @team-lead — 2026-11-21

From POLY-137 (ruling follow-up; SECURITY R-24): BetterAuth sets no timeout on the token call to Google or GitHub. The sign-in service's 15-second idle-in-transaction timeout now bounds a slow provider, but the call itself should time out. Also from POLY-150: the held-sign-in 302 for the Google and GitHub paths belongs here; the magic-link half was done in POLY-137.

### @team-lead — 2026-11-23

From POLY-100 (2026-11-24, Principal's decision in process/DECISIONS.md): the production web server and image build (vite build, the first mount of the server and /api/v1/health, the startup zone check) are split out of this issue into POLY-161, ahead of POLY-104. Remove those criteria here when POLY-161 starts.

### @team-lead — 2026-11-24

Two criteria removed here and done in POLY-161 (its ruling R11, `process/cairn/reviews/POLY-161/ruling.md`): "No SvelteKit route is served by the image before POLY-86's signed-out guard is in" and "The image build stage runs `vite build` with dev dependencies and copies only `apps/web/build` forward". The startup zone check and the served health path moved there too. What stays here is the two providers.

### @team-lead — 2026-11-24

From the M1 regroup (2026-11-25, architect's review): the first criterion (each button completes sign-in on staging) can only be shown after POLY-104. The code is built and tested before that; the staging proof is the last step and sits on M1's critical path (POLY-160's staging gates, POLY-104, this issue's staging proof, POLY-106). The Principal registers the Google and GitHub OAuth apps; needed by about 2026-12-01 for the M1 target.

### @team-lead — 2026-11-28

Condition from the Principal's decision of 2026-11-28 (`process/DECISIONS.md`; SECURITY R-23): a provider sign-in attaches an invitation only with its token. The emailed link carries the token and the flow carries it through the provider redirect; a callback for an invited address with no token creates nothing and shows the invite-only message, with a way to enter the code by hand. The second acceptance criterion ("no invitation creates nothing") now also covers "an invitation exists but no token was presented"; a test per provider. The sign-up definers take the token as optional today (`$1 IS NULL OR i.token_hash = $1` in migration 0023); this issue makes it required on the provider paths and on the magic-link verify, with seceng at the ruling.

### @team-lead — 2026-11-28

seceng's ten conditions for the token rule are waiting in `process/cairn/reviews/POLY-88/seceng-conditions-token.md`; this loop's ruling carries each one or says why not. Decided by the lead with it (condition 2): on the callback the token and the IdP's verified email must both match the invitation; an invitee whose Google or GitHub address differs from the invited one is refused and signs up by password or is re-invited at that address. Doc work for this loop: the PRD says so in the invitation story (product-manager), and ARCH §3.1c ("needs a verified email when no token is given") changes when the definers refuse a null token (architect). Built state on 2026-11-28: the definers take the token as optional, and no route reaches that branch (no provider is configured; magic-link sign-up is off), so configuring a provider before this rule lands opens it.

### @team-lead — 2026-11-28

Feature started. Branch: `feature/poly-88-sign-in-providers`. The Principal's grant for this loop (2026-11-28): drive to issue completion; the lead takes the decisions on its own recommendations and reports them in the closing summary. The first criterion (each button completes sign-in on staging) needs the Principal's Google and GitHub OAuth apps and is the last step.

### @architect — 2026-11-28

Gate-1 ruling (POLY-88a): read process/cairn/reviews/POLY-88/ruling.md @ 54e49b13 (addendum A1 @ the next commit). It carries seceng's ten conditions (S1 to S10), the build split, the qa seam, the staging runbook (R13), the guards tripped (R15), the verdict checklist and four items for the lead (L1 to L4).

### @architect — 2026-11-28

Gate-1 ruling re-issued whole: read process/cairn/reviews/POLY-88/ruling.md @ f353842c. It replaces 54e49b13 and A1, and carries O1 to O17, DECISIONS @ 074c5a47 and DESIGN 5.15's routes (R11). Criterion 4 is re-worded in place per O10.

### @architect — 2026-11-28

Seam acceptance (frontend-lead-88's finding: apps/web has no /settings page). The ruling's /settings?link=… URLs stay, with no ruling edit. New route apps/web/src/routes/settings/+page.server.ts answers 303 to the fixed path /settings/second-step. It carries the link query only when the value is exactly ok, refused, provider or timeout; any other value, and every other query key, is dropped and nothing is echoed. The target is never built from the request. The route keeps the signed-in gate and cache-control no-store. Test (qa): one case per kept value (303, Location /settings/second-step?link=<v>), plus an unknown value (303, Location /settings/second-step with no query). seceng-88 to see it under O3.

### @architect — 2026-11-28

Seam acceptance (backend-lead-88's measurements M1 to M5 and calls C1 to C4, in the backend-lead's temp/2026-11-28-backend-lead-measurements.md). All accepted, with no ruling edit.
- R3: the hook sets the targets (M1); the alternative form is gone.
- R2: no fallback, since the state is readable in both hooks (M2).
- R4: the provider class comes from the request carrying an IdP error=, never from the code in the library's Location (M3). The provider list is state_not_found, state_mismatch, no_code and invalid_code (M4); please_restart_the_process is not in 1.7.18.
- C1: a 429 from the limiter, and the 404s (an unconfigured provider, private-CA mode, an unlisted path) on /callback/:id, pass through unchanged and delete no state row. R4's rewrite covers every other failed callback. qa: a 6th callback in a minute answers 429, and the state row is untouched.
- C2: the O4 provider check and the session plus sign-in state refusal (to /settings?link=refused) run in the route-policy before-hook, behind the limiter.
- C3: createAuth installs the wrapper only if it is not already installed; installProviderDeadline throws on a second install.
- C4: the notice text is in packages/mail/src/templates.ts, and the worker only renders it.

### @architect — 2026-11-28

Seam answer (qa-engineer-88, O3 in R3): both encoded cases are refused. ourOrigin(value) passes only when two values both resolve to our origin: new URL(value, origin), and new URL(decodeURIComponent(value), origin) with the value decoded once. A value that fails to decode is refused. /%2F/evil.example decodes to //evil.example, and /%09/evil.example decodes to a literal tab that the URL parser drops, giving //evil.example; both are off-origin, so all eight O3 cases are refused (invalid_redirect). Same-origin paths with ordinary encodings, such as /a%20b, still pass. Builder: backend-lead-88 (route-policy.ts). Tests: the eight cases on the redirect keys of the routes that still accept one (/sign-in/email callbackURL, /request-password-reset redirectTo, and the others in REDIRECT_KEYS), plus /a%20b passing. /sign-in/social and /link-social refuse the keys outright (body_refused), as qa has it.

### @architect — 2026-11-28

Seam answer (frontend-lead-88: web has no source for the account's own email, which DESIGN 5.15's Settings rows, notes and unlink dialog show). The source is app.my_second_step(), which gains one column, email text: the caller's own user.email.
- Backend-lead-88 builds it in 0025 with DROP and CREATE, since the return type changes. Owner, search_path, the current_query guard, the session-marker check and EXECUTE to poly_app only are kept as in 0018, and the definers.json row is updated if it records the shape.
- packages/auth gains the field on SecondStep and in its reader, and mySecondStep returns it.
- Only /settings/second-step's page data carries it (no-store, signed-in). The layout's session projection and enter_session are unchanged.
- Nothing else gains an email: list-accounts, get-session and the page's notes stay as they are.
- Tests (qa): the returned email is the caller's own, and a second user's session gets theirs; the layout data and every other page's data hold no email; the 0018 guards still refuse (the direct call shape, no session marker).
seceng-88 to see it.

### @architect — 2026-11-28

Seam for app.fresh_sign_in() (seceng-88's step-up ruling @ 4f304ad6; no ruling edit).
- Signature: app.fresh_sign_in() RETURNS boolean, STABLE, SECURITY DEFINER, search_path = '', in 0025.
- Owner and allowlist: the owner is the same as app.step_up_fresh(), and definers.json gets the row {"function": "app.fresh_sign_in()", "owner": <step_up_fresh's owner>, "execute": ["poly_auth"]}. EXECUTE is revoked from PUBLIC; poly_app and poly_operator have none.
- True only when: the transaction carries a session marker, the marker's user has second_step_at IS NULL, and that session's created_at is in (now() - 300 s, now()] by the database's clock. A future created_at, no marker, or no session gives false, and the function never raises. app.step_up_fresh() is unchanged.
- Call site: packages/auth/src/recent-auth.ts gains requireRecentOrFreshSignIn(). It runs step_up_fresh() first, then fresh_sign_in(), on the request's client, and fails closed when there is no client. route-policy.ts calls it for /link-social and /unlink-account only; every other step-up path keeps requireRecentAuth() unchanged.
- Refusal: the same 403 {"code":"step_up_required","message":"step_up_required"}.
- Tests (qa): seceng's seven @ 4f304ad6. The pgtap/08 count and the auth-service-grants list each gain this one entry, the only exemption.

### @architect — 2026-11-28

Two last additions, decided by the lead; they close the additions for this loop.
(1) The Linked <date> line in Settings gets no new source. frontend-lead-88 measures what GET /api/auth/list-accounts returns once the backend lands. If it carries the account's createdAt, the row shows Linked <date>. If it does not, the row shows Linked with no date, and ux-designer-88 drops the date from DESIGN 5.15.
(2) /unlink-account joins LIMITED in packages/auth/src/options.ts (5 a minute per IP and path; backend-lead-88). Test (qa): the 6th unlink in a minute answers 429, and no account row is removed.
Anything further that is not a defect in what is ruled goes on a follow-up list for the lead, not into this loop.

### @architect — 2026-11-28

Correction to the app.fresh_sign_in() seam @ 129c2cfe: its owner is poly_govern, the same as app.step_up_fresh(). The definers.json row is {"function": "app.fresh_sign_in()", "owner": "poly_govern", "execute": ["poly_auth"]}.

### @architect — 2026-11-28

Correction to R13 step 3 (a defect in the ruled order, found by backend-lead-88). polycarpic-ops provision runs the installed bundle's provision.sh, so running provision before install writes no none files. Running install first lifts the guard, and the deploy timer could deploy in the gap, hitting a missing file and a permanent quarantine (F6). Step 3 becomes:
1. Stop polycarpic-deploy@staging.timer.
2. Confirm polycarpic-deploy@staging.service is inactive.
3. Run install.sh from a reviewed checkout of the merge commit.
4. Run provision --stage host.
5. Run provision-check and confirm it is green, the four oauth files showing none.
6. Start the timer again.
Step 4 then reads: the next deploy after the timer restarts turns healthy. backend-lead-88 writes the exact commands and expected output into INFRA, and that INFRA section is what the lead hands to the Principal. Nothing else in R13 changes.

### @architect — 2026-11-28

Answer (frontend-lead-88, on DESIGN @ 3cfa96b0 item 1): ruling R3 stands. /sign-in/social takes only provider and invitationToken, and the service sets the redirect targets, so a provider sign-in, the Settings 'Sign in again' included, lands on /. seceng accepts this @ e91bd480. Keeping next through a provider sign-in is ruling follow-up 3 (POLY-M2), not this loop. ux-designer-88 states the / landing in DESIGN 5.15 in place of the Settings return. Nothing changes in the build.

### @architect — 2026-11-28

Verdict (gate 4, POLY-88g): read process/cairn/reviews/POLY-88/verdict.md @ 770cda5f. Pass, with criterion 1 (the staging sign-in) open for the Principal. Four follow-ups are listed there for the lead.

### @team-lead — 2026-11-28

Recorded for the loop. backend-lead-88 disclosed that after the worktree guard refused a combined write-and-run command ("too complex to verify"; its remedy: split into plain, separate commands), it wrote the probe with the Write tool and ran it as a plain command. The lead read the refused command and the probe as run: an in-memory BetterAuth instance with fetch stubbed and fake values, no git, gh, network or file access; never committed. Finding: benign, and the split is what the guard asked for. What rested on that probe alone (measurements M2 and M4, accepted @ 51e7c844) was re-shown by qa on the real handler and Postgres before the gate (backend-lead-88 @ 368a788f). Two later refusals were handled by plain separate commands. Reported to the Principal the same turn. qa-engineer-88 separately ran a remove-all-containers command that the classifier refused; it did not retry, and the lead removed its named leftovers.

### @team-lead — 2026-11-28

PR https://github.com/richmosko/polycarpic/pull/165: CI run 46200952005 green on 38386cee, the first run of the final tree (all ten jobs). Merging the code on qa's gate (dadaeaa3, tested 5ffb505f), seceng's clear security gate (10e5fb7e), the design review (d8f6df29) and the architect's verdict (770cda5f, 3dfe7077). The issue stays in review: criterion 1 is the Principal's staging run from INFRA §8.14, and a short follow-up PR ticks it and closes the issue. After this merge staging holds new releases until §8.14's box steps are run.

### @team-lead — 2026-11-29

Criterion 1 observed by the Principal on staging on 2026-11-30 (release bc3dd2d7), so the issue closes. The providers were registered as one Google project and one GitHub OAuth app for staging only, the four values set at hidden prompts, auth and web restarted healthy. One address serves both providers, so GitHub was proven by linking from Settings and then signing in. Found on the way and filed: POLY-155 (the set-up dialog asks a password-less account for a password; a failed code mail shows a catch-all message), POLY-103 (nothing alerts on a failing mail send), POLY-165 (runbook corrections).
