# POLY-169 ruling: passkey sign-in, second step for all

Read against origin 90943df5. seceng's conditions (`process/cairn/reviews/POLY-169/seceng-conditions.md` @ 5e8762c8) are part of this
ruling: every condition there (K1–K7, B1–B7, O1–O4, V1–V5, I1–I7, R1–R12, H1–H2, M1–M2) binds as if written here, and is cited by its
id, not restated. This file adds the seam, the placement and the order. Measurements are cited by source; anything else is tagged
(unmeasured) and gates nothing.

## R1: the design, criterion by criterion

**R1.1 The viewer gate (AC 1, 2; seceng V1–V5, R6).** Migration `0027` replaces `app.second_step_needed()` (CREATE OR REPLACE, same
signature, owner and ACL kept) with V1's predicate: any membership row on an entity where `app.own_person_exempt()` is false, with no
role list. Its three readers follow with no copy (V2): `app.second_step_required()` (web's handle, `hooks.server.ts` unchanged),
`app.check_factor_removal()` (V4) and `app.my_second_step().needs_a_method`. `app.second_step_required()` is also replaced, to be
true while a reset is pending (R6). The gate reads the session, not the route that made it, so it holds after a Google or GitHub
sign-in. The builder greps every caller of `second_step_needed` and stops if one assumes manager-or-owner.

**R1.2 Passkey sign-in (AC 3, 4, 5; K1–K7, B1–B7, H1–H2).** No new sign-in route: `/passkey/verify-authentication` already makes a
whole session for the passkey's owner inside `withSignInTx` (`handler.ts` `SIGN_IN_TX`), and no hold matches it (`SIGN_IN_PATHS`
holds three other paths). So the session counts as second-step-passed by construction, with no per-session flag. It does not stamp
`recent_auth_at` (O3). Where each condition lands:
- `packages/auth/src/options.ts`: K1's `authenticatorSelection`, the `credProps` registration extension (K3), the user name and display
  name (K4), `updateAge`/`expiresIn` (I1, I2). `userVerification: 'required'` is what turns on `requireUserVerification` on both verify
  paths (code-read, @better-auth/passkey 1.7.18 `index.mjs` 434, 566), so K6 needs no code of ours beyond the option.
- `packages/auth/src/passkey-sign-in.ts` (new) holds two things. First, the plugin's `registration.afterVerification`, which enforces
  K2's UV=0 refusal and K3's `rk === false` refusal before the passkey row is written (code-read, `index.mjs` 450, ahead of the
  `create` at 469). It throws or returns `undefined`, never a `userId` or `name`. Second, an after-hook that maps every refusal of
  `/passkey/verify-authentication` to B3, or to B4 for a verified assertion on a held credential. B4 needs the assertion verified before the hold refuses. If the plugin's order (counter UPDATE, so
  the hold trigger, after verify) does not hold on 1.7.18, the builder stops and reports.
- `packages/auth/src/route-policy.ts`: K4's refusal of a `name` query; `/passkey/generate-authenticate-options` into `LIMITED` (B5);
  the `/sign-in/social` `callbackURL` target `/` becomes `/passkey-offer` (R1.3); H1's pinned `hashes` set unchanged.
- `0027`: K5's UNIQUE constraint on `passkey.credential_id`, failing on duplicates.
- Web: a "Sign in with a passkey" button on `/sign-in` with B1's call shape and B2's one browser-side message, then `next`
  (safe-next). No conditional mediation (autofill) in this issue.

**R1.3 The offer after sign-in (AC 6; O1–O4).** A signed-in page, `apps/web/src/routes/passkey-offer/` (`+page.server.ts` reads
`app.my_second_step()`; gated like every page, so a gated user meets the set-up page instead). The client sends a person there after a
sign-in that used no passkey: from `/sign-in` after a password sign-in with no hold, from `/sign-in/second-step` after a code or
backup code, and from provider and magic-link sign-ins through the pinned `callbackURL`. A passkey sign-in goes straight to `next`.
The offer is a convenience and never a control. The server trusts nothing from it, and "Not now" is a device-local choice (a
non-credential cookie or local storage; the design picks), never a database column. It opens the existing set-up dialog on the
existing endpoints (O1), with the proofs O2 (first method: the password typed again), O3 (added method: Confirm it's you, then the
24-hour hold) and O4. O4's provider-only path changes `packages/auth/src/reauth.ts` (`/second-step/reauth` takes the code with a
session under 300 s in place of the password) and `anchor.ts` (the `recent_sign_in_required` answer).

**R1.4 The idle limit (AC 7; I1–I7).** The clock is `session.expires_at`, and the database guards it (I3). `0027` carries:
- I3's `BEFORE INSERT OR UPDATE OF expires_at` clamp trigger on `public.session`, and the one-time clamp of existing rows;
- `app.enter_session(text)` replaced with the 0016 body and I2's slide (`<= now() + 23 hours` → `LEAST(now() + 1 day,
  created_at + 30 days)`), the SKIP LOCKED single write kept.
BetterAuth's side is `options.ts` (`expiresIn` 1 day, `updateAge` 1 hour); `freshAge` stays 30 days (ARCH §3.1c says why). The
readers are unchanged (I4). "Use" is I2's definition. Static assets touch no session. I6 is pinned by a source check and an e2e test.

**R1.5 The viewer invitation (AC 8).** The only invitation surface built is `/sign-up`, shown before `app.accept_invitations` seats
the viewer. It gains the sentence the design gives. Every sign-up already lands on `/settings/second-step?setup=1`, so the sentence is
true for an entity invitation and an operator one alike. No owner invitation mail exists yet; when one is built it carries the same
sentence (DESIGN records it).

**R1.6 The read-out code (the 2026-11-30 decision; R1–R12).** Everything in `0027`, by poly_govern definers:
- the table `app.reset_code` (R1), FORCE RLS, privileges as R9;
- `app.reset_second_step(text)` dropped and made again `RETURNS text`, with the 0026 body plus R1's code, owner `poly_govern`,
  REVOKE PUBLIC, EXECUTE `poly_operator` alone;
- the new `app.confirm_reset_code(text)` (R4);
- `app.confirm_email_challenge(text)` (CREATE OR REPLACE) with R3's condition on minting a grant. Every first-factor write already
  needs that grant, so this is the only check;
- `app.sync_second_step()` (CREATE OR REPLACE) deleting the row on the first-method path (R2);
- `app.second_step_required()` (R6, above);
- `app.my_second_step()` dropped and made again, as 0025 did, with `has_password` (O4) and `reset_code_needed` (R5).
Outside the database: the route `/second-step/confirm-reset-code` in the `secondStepAnchor` plugin (`anchor.ts`, R4). In
`packages/tenancy/src/operator-reset.ts`, `resetSecondStep` returns the code, and in `apps/worker/src/cli/user-reset-mfa.ts`,
`runUserResetMfa` prints R8's two lines. `infra/ops/commands/cli.py` passes stdout through `run_inherit` (line 54), and the operator
service's logging driver is `none` (measured: `infra/compose/prod.yml` 178, `staging.yml` 174), so no wrapper change is expected.
`infra/postgres/gate-check.sql` gains R9's pins. A request-order rule for the set-up page: `/second-step/confirm-reset-code` is sent
before `/second-step/confirm-code`, whatever order the fields are shown in. A mailed code confirmed first answers false (R3) and
counts as a wrong entry.

**R1.7 The set-up dialog (the carried defects).** `SecondStepSetup.svelte` changes four things:
- the subtitle no longer says only owners and managers need a second step;
- a password-less account sees no password field (O4);
- a failed code send gets its own line;
- the read-out field appears when `reset_code_needed` is true (R5).

## R2: cost and shape, for the Principal

- **Measured basis** (`process/cairn/metrics/calibration.jsonl`: the sum of each loop's sub-issue `cost_usd`, teammates only):
  POLY-149 $34, POLY-152 $41, POLY-153 $27, POLY-170 $40, POLY-171 $12, POLY-168 $18, POLY-100 $293. POLY-100 came to $463 in all (the
  lead's record), so the lead's share there was about 37%. For other loops that share is (unmeasured).
- **This issue:** about POLY-152, POLY-153 and POLY-171 together, across the database, the sign-in service and the screens, plus the
  design. seceng's additions (the unique credential id, credProps, the clamp trigger, the provider-only re-check, the route walk) are
  in this figure. Teammates $100–165; **whole loop $170–260** (unmeasured). Your $250–350 holds only if review rounds repeat POLY-100's,
  whose rounds came from container and box code. This issue touches none.
- **Read-out code:** in this loop, teammates $20–35 (unmeasured): one table, one new definer, three bodies replaced, one route, one
  field, the CLI lines, about ten tests. As its own loop, the same work plus a loop's fixed cost (plan, rulings, review, CI, PR; the
  smallest measured loops cost $12 and $18 in all): teammates $35–55, and seceng's $60–120 whole. **Cheaper here, by about $15–25 in
  teammate cost**, and the enrolment path is reviewed once instead of twice. Confirmed.
- **Shape: one PR.** The parts share `options.ts`, `route-policy.ts`, `anchor.ts`, `SecondStepSetup.svelte`, migration `0027`,
  SECURITY C-03/§4.1 and ARCH §3.1c. A split pays three rulings, reviews and doc regenerations over the same files, about $30–50 more
  (unmeasured). The build goes in thin slices, each green before the next starts: (1) `0027` and its db tests; (2) the sign-in service;
  (3) the screens.
- **If the Principal prefers a split**, here are the cuts and the order:
  - (a) passkey sign-in and the offer: AC 3–6, K, B, O, and R1.7's defects;
  - (b) the second step for every account: AC 1, 2 and 8, V, R, and the C-03 text. (b) follows (a), so viewers enrol with keys the
    button can use;
  - (c) the idle limit: AC 7, I. It stands alone at any point, about $10–20 (unmeasured).

## R3: tests qa writes first

Every seceng `[red]` item is committed and shown red on 90943df5 (or on its planted fault) before the build; the rest of seceng's
items are tested in the same commit. Every refusal asserts SQLSTATE and message (db) or status, `code` and message (HTTP); every
guard has its positive case. Tags: (db) needs Postgres; (e2e) is Playwright with the CDP virtual authenticator; (unit) needs neither.
- `tests/db/second-step-gates.test.ts` (db): V1's four cases, and R6.
- `tests/db/last-method-guard.test.ts` (db): V4.
- `tests/db/enter-session-slide.test.ts` (db): I1, I3, I5 (a)–(e), on the database side.
- `tests/db/auth-refresh.test.ts` (db): BetterAuth's refresh writes `now() + 1 day` after an hour and not before (I2), and I5 (a)'s
  401 from `/api/auth`.
- `packages/auth/src/options.test.ts` (unit): I1, I2, `freshAge` 30 days, K1's configuration.
- `packages/auth/src/route-policy-shape.test.ts` (unit): H1's exact `hashes` set; B5; `/second-step/confirm-reset-code` is anchor
  and in `LIMITED`; `SIGN_IN_PATHS` does not hold `/passkey/verify-authentication`; `callbackURL` is `/passkey-offer`.
- `packages/auth/src/hash-limit.test.ts` (unit): H2.
- `tests/db/auth-route-policy.test.ts` (db): K1's answer, K2, K3, K4, B3 (each cause; status, body bytes and cookie names
  compared), B4, B6/M2, and R4's route answers.
- `tests/db/auth-second-step.test.ts` (db): K5.
- `tests/db/step-up-reauth.test.ts` (db): O3's "no stamp from the sign-in", and O4's re-check with and without a fresh session.
- `tests/db/second-step-flow.test.ts` (db): O2's four direct calls, and O4's `recent_sign_in_required`.
- `tests/db/second-step-challenge.test.ts` (db): R3's four cases, R4's refusals, the 5th-entry void, and the exact-call refusal.
- `tests/db/second-step-reset.test.ts` (db): R1, R2, R8's stdout and log checks, R9's snapshot delta (re-captured deliberately and
  reviewed by seceng), and R10's double-reset rollback.
- `tests/db/auth-service-grants.test.ts` (db): poly_auth's privilege literal gains exactly `confirm_reset_code` (R9).
- `tests/db/gate-check.test.ts` (db): R9's pins and the reset's body tripwire.
- `tests/db/second-step-screens.test.ts` (db): `my_second_step()` returns `has_password` and `reset_code_needed`.
- `apps/web/src/keepalive-source.test.ts` (new, unit): I6's source check, shown red with the planted `setInterval`.
- `apps/web/tests/e2e/viewer-gate.spec.ts` (new, e2e): V3's route walk, after a password sign-in and after a Google and a GitHub
  sign-in, plus the exempt user who passes everywhere; after a passkey enrolment the viewer reaches `next`.
- `apps/web/tests/e2e/sign-in-passkey.spec.ts` (new, e2e):
  - the button exists;
  - an internal and a USB ctap2 resident-key authenticator each sign in with no address and reach `next`;
  - K6's UV=0 assertion is refused;
  - B2's browser outcomes share one message;
  - B3 and B4 as the page shows them.
- `apps/web/tests/e2e/passkey-offer.spec.ts` (new, e2e): O1, the offer after a password sign-in and not after a passkey sign-in, and
  "Not now" reaching `next` and staying dismissed on that device. O3's added passkey is shown as held.
- `apps/web/tests/e2e/second-step.spec.ts` (e2e): O4's dialog with no password field, a failed send's own line, and the read-out
  field after a reset (a wrong code refused, the right one, then a passkey enrolled).
- `apps/web/tests/e2e/keepalive.spec.ts` (new, e2e): I6's 25 simulated hours.
- `apps/web/tests/e2e/sign-up.spec.ts` (e2e): the second-step sentence before the create button.
- `tests/infra/ops/test_cli.py` (unit): R8, the operator service's logging driver stays `none`, and nothing reaches `deploy.log`.

There is no new `tests/db` file: every db suite above is already in DB_AREAS `auth`. The Playwright config's glob finds the e2e specs.
M1 is the operator's and does not block the build. M2 is backend's, measured before B6 is marked.

## R4: paths (paste into `cairn set <ID> paths=...`)

- qa-engineer: `<own issue file>,tests/db/second-step-gates.test.ts,tests/db/last-method-guard.test.ts,tests/db/enter-session-slide.test.ts,tests/db/auth-refresh.test.ts,tests/db/auth-route-policy.test.ts,tests/db/auth-second-step.test.ts,tests/db/step-up-reauth.test.ts,tests/db/second-step-flow.test.ts,tests/db/second-step-challenge.test.ts,tests/db/second-step-reset.test.ts,tests/db/auth-service-grants.test.ts,tests/db/gate-check.test.ts,tests/db/second-step-screens.test.ts,tests/db/helpers/**,packages/auth/src/options.test.ts,packages/auth/src/route-policy-shape.test.ts,packages/auth/src/hash-limit.test.ts,apps/web/src/keepalive-source.test.ts,apps/web/tests/e2e/**,tests/infra/ops/test_cli.py`
- backend-lead: `<own issue file>,packages/db/migrations/0027_*.sql,packages/db/migrations/meta/**,packages/db/src/schema/second-step.ts,packages/db/src/schema/auth.ts,packages/db/sql/definers.json,packages/tenancy/permission-matrix.json,packages/auth/src/options.ts,packages/auth/src/route-policy.ts,packages/auth/src/anchor.ts,packages/auth/src/reauth.ts,packages/auth/src/passkey-sign-in.ts,packages/auth/src/web/second-step.ts,packages/tenancy/src/operator-reset.ts,apps/worker/src/cli/user-reset-mfa.ts,infra/postgres/gate-check.sql,layers.json`
- frontend-lead: `<own issue file>,apps/web/src/routes/sign-in/**,apps/web/src/routes/passkey-offer/**,apps/web/src/routes/sign-up/+page.svelte,apps/web/src/routes/settings/second-step/**,apps/web/src/lib/second-step/**,apps/web/src/lib/auth/**`
- devops-engineer: `<own issue file>,docs/INFRA/**`, plus `infra/ops/commands/cli.py` only if the R3 test shows it must change.

`layers.json` goes to backend because `reservedLiterals` names the reset definer, and gains `confirm_reset_code`. `packages/db/src/schema/auth.ts` is
for K5's constraint wherever the passkey table's Drizzle schema lives; the builder corrects the path if it lives elsewhere. No builder
needs the eslint config, `package.json`, `infra/ci/changes.mjs` or `tests/ci/**`. A builder who finds otherwise stops and reports.

## Addendum A1: existing tests the ruling changes (qa's table, `red-run.md` @ 85a9ac6f)

- **Paths.** qa's paths gain `tests/db/session-handle-enter.test.ts,tests/db/auth-session.test.ts,tests/db/second-step-lock.test.ts,tests/db/worker-mail-jobs.test.ts,tests/db/auth-method-hold.test.ts,tests/db/matrix.test.ts,tests/db/pgtap/08_poly_auth_grants.sql`.
  `tests/db/helpers/**` is already there.
- **The edits.** Each change in the table is ruled as listed, against the condition named beside it. The removal of
  `second-step-gates` C2 is ruled too: V1 makes its answer the opposite. seceng checks that no other change loosens a test.
- **`app.confirm_reset_code(text)`** returns boolean (false for every refusal, so the count commits).
  - With no marker it refuses 42501 `no user in context`.
  - The route strips spaces.
  - A malformed entry is not counted toward the five, as seceng's addendum A1.3 rules. It can never be right, so counting it would
    only let a typo burn a try.
  - seceng's A1.1 (`app.reset_pending()`) and A1.2 (the exact privileges) bind as written. Backend's paths cover them in `0027` and
    `gate-check.sql`.

## Addendum A2: a viewer invitation waits for the second step (DECISIONS 2026-11-30, dfcebd55)

- **`0027` replaces two bodies and adds one column.**
  - `app.accept_invitations(bytea)`: an entity viewer row is claimed (`claimed_at`, `claimed_user_id`), with no membership row and
    `accepted_at` null, as manager and owner rows are. An entity-less (operator or bootstrap) row is accepted at once, as today.
  - `app.seat_claimed_invitations()`: its role filter covers `viewer`.
  - `app.my_second_step()`: one more column, `invitations_waiting int`. It counts the user's claimed, unrevoked, unaccepted rows that
    name an entity, and carries no entity id or name.
  - R1.1's gate stays as the backstop for a seated viewer after a reset.
- **seceng's addendum A2** (P1–P6, the V1–V4 fixture, V5 narrowed; @ 6d0ed50e) binds as written. That includes P3, which belongs in
  `0027`. `app.require_second_step_for_role()` (0013; trigger `membership_05_second_step`; owner `poly_govern`) is CREATE OR REPLACEd so
  that its role early-return applies to UPDATE only, and an INSERT of any role is checked. Its UPDATE rule, superuser pass and
  own-Person exemption stay unchanged. The test goes in `tests/db/second-step-gates.test.ts`, under qa's paths. No writer conflicts:
  - seat_creator and provisionPerson are covered as today;
  - accept_invitations no longer inserts for an unenrolled user;
  - seat_claimed_invitations runs after `second_step_at` is set (0021 line 252).
  P1 adds a branch for an already-enrolled user, who is seated at claim. P4's `poly_app` read test also goes in `second-step-gates`.
  seceng's A3 (@ b78bc189) binds as written. Its generated `account.has_password` column goes in `0027` and
  `packages/db/src/schema/auth.ts`, both already backend's. Its A3.4 tests go in `second-step-screens`, and its snapshot entry joins
  R9's.
- **Already-enrolled user.** The claim runs only in the sign-up transaction (`signup_txid`), where `second_step_at` is null, so P1's
  enrolled branch is a fixture-only path that fails safe. Seating runs at every change of `second_step_at` from null to set, so
  enrolling again after a reset seats any claim still pending.
- **The 1-to-2 owner transition** revokes a claimed, pending viewer invitation, with its audit row and its notice to the inviter. This
  needs no code: the 0023 trigger already revokes every `owner` row with `accepted_at` null. A test pins it. A row revoked this way
  seats nothing at enrolment.
- **Tests (qa).**
  - `[red]` in `auth-signup-invite`: viewer sign-up leaves the row claimed, with no membership.
  - `[red]` in `provider-signup`: the same after Google and GitHub.
  - `[red]` in `second-step-gates`: a first TOTP and a first passkey each seat; an unenrolled invitee's `has_role` and
    `visible_entities` show nothing.
  - In `second-step-gates`: a revoked row seats nothing; `invitations_waiting` counts.
  - In `owner-transition`: the 1-to-2 revoke.
  - `[red]` in e2e `viewer-gate`: sign up, see only one's own Person with no gate, enrol, then see the entity.
  - Changed on purpose: the cases that assert a viewer seated at sign-up in `auth-provision-person`, `operator-invite`,
    `auth-new-user-step`, `owner-transition`, pgTAP `05_invitation` and `13_provider_invitation`.
  - V3 and V4 seat their viewer through a reset or a fixture.
- **Paths (qa) gain** `tests/db/auth-signup-invite.test.ts,tests/db/provider-signup.test.ts,tests/db/auth-provision-person.test.ts,tests/db/operator-invite.test.ts,tests/db/auth-new-user-step.test.ts,tests/db/owner-transition.test.ts,tests/db/pgtap/05_invitation.sql,tests/db/pgtap/13_provider_invitation.sql`.
  Backend's and frontend's paths are unchanged.
- **Design (R6) gains two rules.**
  - No entity name, owner or inviter is shown before seating. The set-up page and the offer say "an invitation is waiting" when
    `invitations_waiting > 0`.
  - R1.5's sentence says the shared books appear once a second step is set up.

## Addendum A3: where a magic-link sign-in lands (R1.3)

- **Today.** No web page starts a magic link. BetterAuth takes `callbackURL` from the `/sign-in/magic-link` body, checked only to be
  same-origin (`route-policy.ts` 214), and lands on `/` when there is none.
- **The fix (backend, `packages/auth/src/route-policy.ts`).** `/sign-in/magic-link` joins `FLOW_STARTS`:
  - its body is closed to `['email']`;
  - the service sets the targets `{ callbackURL: '/passkey-offer', errorCallbackURL: '/sign-in' }`;
  - any other key, a client-sent `callbackURL` included, is refused as for `/sign-in/social`.
  A held user still goes to `/sign-in/second-step`, which forwards to `/passkey-offer` (R1.3). The design words the error notice.
  Frontend builds nothing.
- **Pins (qa).**
  - `packages/auth/src/route-policy-shape.test.ts` (unit): the two targets and the closed key list.
  - `tests/db/auth-route-policy.test.ts` (db): the mailed link's `callbackURL` is `/passkey-offer`, and a client-sent `callbackURL` is
    refused, with status and `code` asserted.

## Addendum A4: K2's code, and two handler edits (R1.2, R1.6)

- **K2's code.** On 1.7.18, `verifyRegistrationResponse` with `requireUserVerification` refuses a UV=0 response before
  `registration.afterVerification` runs (code-read, `index.mjs` 428–450), and writes no passkey row (469). The grant is therefore not
  consumed.
  - An after-hook in `passkey-sign-in.ts` maps every `FAILED_TO_VERIFY_REGISTRATION` on `/passkey/verify-registration` to 400
    `{"code":"passkey_not_accepted","message":"passkey_not_accepted"}`, without parsing the attestation.
  - A `userVerified` check stays in `registration.afterVerification` as a backstop (seceng), with the same answer.
  - K3's `rk` check is unchanged.
- **`packages/auth/src/handler.ts`, backend.**
  - `/second-step/confirm-reset-code` commits on its 403 `invalid_code` only, so a wrong entry's count survives (R4). It commits on
    no other refusal.
  - After a rolled-back passkey request, the response clears the WebAuthn challenge cookie and sets no session or handle cookie.
  - Backend's paths gain `packages/auth/src/handler.ts,packages/auth/src/cookie-lifetime.ts`.
- **qa's tests that change** (all within qa's paths):
  - `tests/db/auth-route-policy.test.ts`: K2's case asserts the code above. A second non-UV failure (a bad attestation signature)
    gets the same answer, with no row and the grant still live. B3's and B4's cookie-name sets include the cleared challenge cookie
    and no session or handle cookie.
  - `tests/db/second-step-challenge.test.ts`: through the route, a wrong read-out entry is still counted after its 403 (one commit),
    and five malformed entries leave the count at zero.

## Addendum A5: a new account's first landing, and the late rulings

- **A new account lands on `/passkey-offer`.** This replaces R1.5's "every sign-up already lands on the set-up page". The offer page
  shows its waiting state while `invitations_waiting > 0` (DESIGN 5.16), else the plain offer. It is gated like every page, so a
  seated user with no method still meets the set-up page. Where each path sets it:
  - **Password sign-up** (frontend): `apps/web/src/routes/sign-up/+page.svelte` goes to `/passkey-offer` on success, not
    `/settings/second-step?setup=1`.
  - **Google or GitHub sign-up** (backend): `packages/auth/src/route-policy.ts` `FLOW_STARTS['/sign-in/social']` sets
    `newUserCallbackURL` to `/passkey-offer`.
  - **Magic link:** creates no user (`disableSignUp`), so nothing changes.
- **Pins (qa).** These replace the old `?setup=1` pin.
  - `packages/auth/src/route-policy-shape.test.ts`: `newUserCallbackURL` is `/passkey-offer`.
  - `tests/db/provider-signup.test.ts`: a new provider account's callback redirects to `/passkey-offer`.
  - `apps/web/tests/e2e/sign-up.spec.ts`: a password sign-up with an entity invitation lands on the waiting state, and one with an
    operator invitation lands on the plain offer.
  - `apps/web/tests/e2e/providers.spec.ts`: the same for a Google sign-up.
  - `apps/web/tests/e2e/viewer-gate.spec.ts`: a seated viewer after a reset is sent from `/passkey-offer` to the set-up page.
- **Registration refusals (corrects A4).** Only the library's 400 `FAILED_TO_VERIFY_REGISTRATION` is renamed to 400
  `passkey_not_accepted`. Its 500 (a failed write, a database refusal or fault) stays a 5xx: seceng A4.2.
- **Faults during passkey sign-in: seceng A4.3.** The routing pool (`packages/auth/src/routing-pool.ts`) marks the request when one
  of its queries fails. The mark is per request, in the pool's AsyncLocalStorage scope, and carries the failure's SQLSTATE and message.
  `passkey-sign-in.ts` answers from A4.3's explicit list, matched on SQLSTATE and the exact message:
  - `method_on_hold` gives B4's 403;
  - "a passkey belongs to its own user" gives B3's 401;
  - "a passkey's counter never goes down" gives B3's 401, and logs `passkey.counter_regressed` with `passkey_id` only (A4.4);
  - anything else, "a passkey is written under a user" and a missing grant included, gives a 500 with no session or handle cookie.
- **seceng A4.1 and A4.5** bind as written: the challenge pin, and pgTAP 02's exemption for `app.reset_code`.
- **A failed code send: seceng A5.1–A5.5.** `anchor.ts` catches `senders.sendCode` only and answers 502 `mail_send_failed` with no
  commit header. A suppressed send stays the same 200 as a sent one. The dialog's states follow A5.4.

## R5: docs (current design only: no version runs, change notes or development status)

- ARCH (architect, at the verdict): §3.1c and the `email_challenge` row of §3.1. They gain viewers in the gate, passkey sign-in, the
  idle clock and its clamp, and the read-out code.
- SECURITY (seceng): C-03 and §4.1 (with V5's limit), T-107 and R-37 (R12).
- INFRA §7.5 (devops-engineer): R11.
- PRD (product-manager, or whoever the lead dispatches): the second-step story for every account, and the one-day idle limit.
- DESIGN (ux-designer, POLY-169c): the screens, built from R6 below.

## R6: what the design must not assume

- That the server knows whether a device holds a passkey: the offer follows every sign-in that used none.
- That a passkey an enrolled user adds from the offer works at once: it is held 24 hours and mailed (O3, B4).
- That the passkey button can name an account or say whether one exists (B2, B3, B7).
- That a sign-in's own password or code counts for the offer: a first method asks for the password again (O2), and an added one asks
  for Confirm it's you (O3).
- That a read-out code can be resent or recovered: a lost, expired or voided one needs another reset (R2, R8).
- That the mailed code is confirmed before the read-out code: the page sends the read-out code first (R1.6).
- That a gated viewer can leave a shared entity or delete their account from the set-up page: every other page is gated.
- Any idle countdown, "stay signed in" prompt or keep-alive request (I6).
- That an old security key without a PIN still works (K7).

## For the Principal (via the lead)

1. Shape: one PR (recommended), or the three-way split in R2.
2. seceng's P1 (R-37's new residual): the architect concurs with approval.
3. A gated viewer who will not enrol cannot leave the entity or delete their account themselves; an owner removes them. A way out
   from the set-up page is not in this issue (unmeasured cost). Recommendation: accept for now.
