# POLY-169 — seceng conditions: passkey sign-in, second step for all

Read against 90943df5: `packages/auth/src/{options,route-policy,handler,second-step,anchor,reauth,session-handle,cookie-lifetime}.ts`,
`@better-auth/passkey` 1.7.18 `dist/index.mjs` (registration, authentication), better-auth 1.7.18 `api/routes/session.mjs` (refresh),
`apps/web/src/hooks.server.ts`, migrations 0013 (`second_step_needed`, `second_step_required`, `confirm_email_challenge`,
`reset_second_step`), 0014 (the auth marker), 0016 (`enter_session`), 0021 (`passkey_12_method_hold`, `refuse_last_method`),
`infra/ops/commands/cli.py`, `apps/worker/src/cli/user-reset-mfa.ts`, `infra/compose/prod.yml` (operator service), SECURITY C-03, §4.1,
T-107, R-37.

`[red]` = committed and shown failing on the current code, or on a planted fault where the test pins a property that holds today, before
the build that makes it pass. Every refusal names its status, its `code` and its message; a database refusal names its SQLSTATE and text.

## What the code does today (the facts the conditions rest on)

- Registration uses the plugin's defaults: `residentKey: "preferred"`, `userVerification: "preferred"`. Sign-in and the held step's
  passkey check do not require user verification (`requireUserVerification` is true only when the plugin's `userVerification` is
  `"required"`). Only Confirm it's you (`reauth.ts`) asks for it.
- `/passkey/verify-authentication` is open and already a whole sign-in: the held page calls it with no session, so the options carry no
  `allowCredentials`, and any registered discoverable passkey signs its own owner in. The button exposes a path that exists.
- Its refusals differ: `PASSKEY_NOT_FOUND` (401), `AUTHENTICATION_FAILED` (401/400), `CHALLENGE_NOT_FOUND` (400). A held passkey's
  42501 from `passkey_12_method_hold` is raised inside the plugin's `try` and comes back as `AUTHENTICATION_FAILED`.
- `passkey.credential_id` has an index and no unique constraint.
- `/passkey/generate-authenticate-options` is unauthenticated, writes a verification row per call, and is not in the rate-limited list.
- Sessions: `expiresIn` 7 days, `updateAge` 1 day. Two writers slide `expires_at`: `app.enter_session` (web, once a day, capped at
  `created_at + 30 days`) and BetterAuth's `getSession` in `dispatch` (every `/api/auth` request, uncapped; the readers enforce the cap).
- `app.second_step_needed()` counts `manager` and `owner` rows only. The provider-only account cannot pass Confirm it's you by code
  (`/second-step/reauth` answers 403 `password_required`), so it cannot add a method unless it already has a passkey.
- The operator service logs to driver `none`; its stdout reaches the operator's terminal only.

## 1. Registration options (hardware keys and the button)

- K1 `[red]` The passkey plugin is configured with `authenticatorSelection: { residentKey: 'required', userVerification: 'required' }`
  and `attestationType` stays `none`. A test pins the `/passkey/generate-register-options` answer's `authenticatorSelection` as exactly
  `{ residentKey: 'required', requireResidentKey: true, userVerification: 'required' }`. A discoverable credential is what lets the button
  work with no address typed; user verification is what makes one passkey two factors (the device and its PIN or biometric).
- K2 `[red]` `/passkey/verify-registration` refuses a response whose authenticator data has UV = 0: 400
  `{"code":"passkey_not_accepted","message":"passkey_not_accepted"}`, no passkey row, no audit row, no outbox row, the grant not consumed.
  Test with a software authenticator that does not set UV.
- K3 The registration options request the `credProps` extension. A response that reports `credProps.rk === false` is refused with 400
  `{"code":"passkey_not_discoverable","message":"passkey_not_discoverable"}` and writes nothing. A response with no `credProps` is
  accepted (K1 already made the browser refuse a non-discoverable key).
- K4 The service sets the credential's user name to the account's email and its display name to the user's name. A `name` query on
  `/passkey/generate-register-options` is refused with 400 `{"code":"body_refused","message":"body_refused"}`; only
  `authenticatorAttachment` passes. The account picker then tells two accounts on one key apart; the caller never chooses the label.
- K5 `[red]` `passkey.credential_id` is UNIQUE across all users. A second row with an existing credential id is refused with 23505 on the
  new constraint, whichever user it is for. The migration fails if duplicates exist; it never drops one silently. Without it, sign-in's
  lookup by credential id picks an arbitrary row.
- K6 `[red]` Authentication requires user verification on every passkey path: the options say `userVerification: 'required'`, and
  `/passkey/verify-authentication` verifies with `requireUserVerification: true`. An assertion with UV = 0 gets B3's answer and no session.
- K7 **Keys already registered that will not work with the button, and what happens to them.**
  - (a) A FIDO U2F-only security key, or a CTAP2 key used with no PIN: it cannot pass user verification. After K6 it stops working at the
    button and at the held step; it already fails Confirm it's you. A new key of this kind cannot be registered (K1, K2).
  - (b) A device-bound credential (`device_type = 'singleDevice'`, `backed_up = false`) registered before this build may be
    non-discoverable: Chrome and Firefox may store a security key's credential as non-discoverable under `"preferred"`. It already fails
    the held page's empty-list request, and it fails the button. It still passes Confirm it's you, which sends an allow-list.
  - What happens to them: nothing automatic. No row is deleted or flagged, and the method list is unchanged. A person whose only working
    method is such a key signs in with a password and another method, or needs an operator reset. Synced passkeys (iCloud Keychain, Google
    Password Manager, Windows Hello) are discoverable and verify the user, so they are not affected.
  - Population: development and staging only, since prod has no user. Measurement M1 below says which staging keys are affected.

## 2. What the passkey button may tell apart

- B1 The button sends no identifier. `/passkey/generate-authenticate-options` is called with no body and no email, and no page asks for
  an address before it. Its answer has no `allowCredentials`.
- B2 The browser's own outcomes (prompt cancelled, no passkey for this site on this device, timeout: `NotAllowedError` or `AbortError`)
  are decided in the browser, send no further request, and get one message for all three. The message may say no passkey was used. It
  may not say that no account exists, or that this device holds none of yours. ux-designer writes the text.
- B3 `[red]` Every server refusal of an assertion other than B4 gets the same answer: 401
  `{"code":"passkey_not_accepted","message":"passkey_not_accepted"}`. The causes are: unknown credential, a removed or reset passkey, a
  deleted user, a bad signature, the wrong origin or RP ID, UV absent, and a challenge cookie that is missing, expired or already used.
  No session or handle cookie is set, and the challenge cookie is cleared. The test drives each cause and compares the status, the body
  bytes and the set of `Set-Cookie` names. Red today: three codes.
- B4 `[red]` A held passkey (the 24-hour hold) answers 403 `{"code":"method_on_hold","message":"method_on_hold"}`, and only after its
  assertion has verified. An invalid assertion for a held credential gets B3. The answer carries no time, method name, email or user id.
  The request's transaction rolls back: no session row, no handle, and no counter change. Red today: it comes back as
  `AUTHENTICATION_FAILED`. Telling "held" apart is allowed because only the holder of the private key can reach it, and they made the
  key. The page may say a new passkey works for sign-in a day after it was added, and nothing more precise.
- B5 `[red]` `/passkey/generate-authenticate-options` joins `LIMITED` under the sign-in limit. Its 429 is the existing one. Today an
  unauthenticated caller writes verification rows without a limit.
- B6 `[red]` if measured present (M2): a successful passkey sign-in answers 200 with the session and handle cookies, and a body that
  carries no session token anywhere. A-38 gives the reason: page script must never see what the HttpOnly cookie hides.
- B7 No answer on this path depends on whether an email has an account, because the path takes no email. A rate-limit or busy answer is
  the same for every caller.

## 3. Proofs for the post-sign-in set-up offer

- O1 The offer appears after a sign-in that created its session by any path except `/passkey/verify-authentication`. It opens the
  existing set-up dialog and posts to the existing endpoints, with no new enrolment route and no new route class. It can be dismissed
  unless the gate (V2) requires a second step, in which case it is the gate.
- O2 `[red]` **First method** (`second_step_at` null), in this order, all in this session. (i) A password typed into the dialog. The
  sign-in's own password check does not count, because a password thief passes it as easily. An account with no credential password
  uses instead a session less than 300 s old. (ii) The mailed code. (iii) The read-out code, while a reset is pending (§6). (iv) The
  factor. A password alone never enrols a first method. The test runs a password-only session that calls
  `/passkey/generate-register-options`, `/passkey/verify-registration`, `/two-factor/enable` and the first `/two-factor/verify-totp`
  directly from the offer's page: each answers 403 `{"code":"email_confirmation_required","message":"email_confirmation_required"}`,
  with no factor row and `second_step_at` still null.
- O3 **Added method** (`second_step_at` set): Confirm it's you in this session within 300 s, as already ruled. The sign-in's own second
  step does not stamp `recent_auth_at`. An added passkey is held for 24 hours and mailed, unchanged, and the offer says it can be used for
  sign-in after the hold.
- O4 `[red]` **Provider-only account (no credential password; POLY-155).** The dialog shows no password field anywhere on such an
  account. `app.my_second_step()` gains a `has_password` boolean, readable by the user about themselves.
  - First method: `/second-step/send-code` with no password succeeds within 300 s of the sign-in. After that it answers 403
    `{"code":"recent_sign_in_required","message":"recent_sign_in_required"}`, and the dialog offers to sign in again with the provider.
  - Added method: on such an account, `/second-step/reauth` takes the TOTP or backup code with a session less than 300 s old in place of
    the password. Without that session it answers 403 `recent_sign_in_required`. Red today: 403 `password_required` leaves no way to add a
    method. The passkey path of Confirm it's you is unchanged.
  - The rest of first enrolment on such an account still rests on the mailbox alone (§4.1 Residual). Nothing here adds to that or
    removes it.

## 4. The gate for viewers

- V1 `[red]` `app.second_step_needed()` is true when the marker user holds **any** membership row, whatever its role, on an entity where
  `app.own_person_exempt()` is false. There is no role list, so a future role is covered by default. Tests:
  - a viewer on another's entity gives true;
  - a user with only their own unshared Person gives false;
  - that Person with a live or claimed invitation on it gives true;
  - a viewer with a held raise gives true.
- V2 One predicate, three readers, none of them copied: web's handle through `app.second_step_required()` on every non-public request,
  `refuse_last_method` in the database, and `app.my_second_step()`'s flag. `app.second_step_required()` is also true while a reset is
  pending (R6). The only exempt paths are still exactly `/settings/second-step` and its `__data.json`.
- V3 `[red]` Route walk. For a viewer session with no second step, every route under `apps/web/src/routes` that is not in
  `PUBLIC_ROUTES` answers 303 to `/settings/second-step?setup=1&next=…`. That covers pages, `__data.json`, form-action POSTs, `+server`
  endpoints and `/api/v1/*`; the two exempt paths are the only exceptions. The set-up page's data carries no row of the shared entity.
  The test enumerates the route files, so a new route is covered. It runs after a password sign-in and after a Google and a GitHub
  sign-in, using the provider fixture. For a user with only their own unshared Person, every route passes.
- V4 `[red]` The viewer's last method. A viewer with exactly one working method has `/passkey/delete-passkey` (with a fresh step-up)
  refused by the database with 42501 `second_step_required`, and `/two-factor/disable` refused the same way. The row is kept, with no
  audit row and no outbox row. With two working methods, one can be removed. A held method is not a working one (unchanged). Once the
  viewer's last shared membership is removed, they can remove their last method. The Settings page offers no remove action on the last
  method while the flag is set.
- V5 C-03 records the known limit. The gate is gate-only: RLS still returns a viewer's rows to `poly_app`, so web is what stops an
  unenrolled viewer. Any second reader (native app, MCP, a bearer token) must check `app.second_step_required()` on every request, or the
  database-held form must be built first. No such reader ships in this issue.

## 5. The idle limit

- I1 `[red]` A new session's `expires_at` is `created_at + 24 h` (`expiresIn` 1 day).
- I2 **What counts as use:** any request that carries the session. That means a web request with the handle cookie, through
  `app.enter_session`, and an `/api/auth` request with the session cookie, through BetterAuth's session read in `dispatch`. Both apply
  one rule: when 23 h or less remain, `expires_at` moves to `LEAST(now() + 24 h, created_at + 30 days)`. BetterAuth's side is
  `updateAge` 1 hour. A session therefore ends 23 to 24 hours after its last request, with at most one write per session per hour.
- I3 `[red]` **Where the clock lives:** in the row, guarded by the database. A `BEFORE INSERT OR UPDATE OF expires_at` trigger on
  `public.session` clamps `NEW.expires_at` to `LEAST(NEW.expires_at, now() + 24 h, NEW.created_at + 30 days)`. A misconfigured service
  therefore cannot lengthen a session. The same migration clamps every existing row the same way.
- I4 The readers are unchanged. `app.enter_session`, the auth marker (0014) and the handler's `cappedOut` each refuse a session past
  `expires_at` or past `created_at + 30 days`.
- I5 `[red]` Tests, using rows set back in time:
  - (a) a session whose `expires_at` has passed gets web's 303 to `/sign-in` with the handle cleared, a 401 from `/api/auth`, and 42501
    `no live session` from the marker;
  - (b) a session in daily use, created 29 d 23 h ago, is slid by a request to exactly `created_at + 30 days` and no further;
  - (c) at `created_at + 30 days + 1 s` that session is refused on all three, though `expires_at` was ahead;
  - (d) a request with more than 23 h left writes nothing;
  - (e) a direct `poly_auth` UPDATE to `now() + 7 days` is stored as at most `now() + 24 h`.
- I6 `[red]` on a planted fault. **No page keeps a session alive by itself.** Nothing in `apps/web/src` issues a request on a timer, a
  socket or a stream: no `setInterval`, no `EventSource`, no `WebSocket`, and no `fetch`, `invalidate` or `invalidateAll` called from a
  timer callback. `kit.version.pollInterval` is unset or 0. Hover preload counts as input. A source check pins this. A Playwright test
  with the clock installed leaves a signed-in page and the set-up page open, with no input, for 25 simulated hours. It asserts no request
  to `/` or `/api/auth` in that time, and that the next navigation lands on `/sign-in`. Shown red with a planted
  `setInterval(() => fetch('/'))`.
- I7 The cookie lifetimes are unchanged (the 30-day `Max-Age` cap). The row is the bound, not the cookie.

## 6. The read-out enrolment code

- R1 **Generated** by `app.reset_second_step` itself, in the reset's transaction. It is 8 digits, taken from 5 bytes of
  `gen_random_uuid()` (the mailed code's source; 40 bits mod 10^8, so no bias that matters), with a fresh row id. It is returned once, as
  the definer's result: the return type becomes `text`, so the definer is dropped and re-created with its owner, EXECUTE and gate-check
  pins.
  - **Stored** in a new table `app.reset_code`: `user_id` (primary key), `id`, `code_hash = sha256(code ‖ ':' ‖ id)`, `created_at`,
    `expires_at = now() + 30 minutes`, `attempts`, `confirmed_session_id`, `voided_at`. A later reset replaces the user's row.
  - The plaintext is never stored, logged, mailed, audited or put into a notification.
- R2 **Pending** means a row exists for the user. It is deleted only in the transaction that sets `user.second_step_at`, in
  `app.sync_second_step`'s first-method path. Expiry, a purge or a used grant never delete it. An expired or voided code leaves the reset
  pending, and no first enrolment is possible until the operator resets again (fail closed).
- R3 `[red]` While a reset is pending, `app.confirm_email_challenge` mints no enrolment grant unless the reset row is unexpired, not
  voided, and has `confirmed_session_id` = the marker's session. Otherwise it answers `false`, as for a wrong code. Tests:
  - after a reset, the mailed code alone gives no grant: `/passkey/generate-register-options` answers 403 `email_confirmation_required`,
    with no factor row and `second_step_at` null;
  - the mailed code and the read-out code give a grant;
  - the read-out code confirmed in session A and the mailed code in session B give no grant;
  - an expired read-out code gives no grant, and the row stays.
- R4 `[red]` **The check** is a new definer, `app.confirm_reset_code(text)`.
  - Exact call `SELECT app.confirm_reset_code($1)`. It needs a user marker and a session, its owner is `poly_govern`, and EXECUTE goes to
    `poly_auth` only.
  - The route is `/second-step/confirm-reset-code`, class `anchor`: it needs a session, and with `second_step_at` set it answers 403
    `second_step_already_set`. It has no `hashes` mark and joins `LIMITED`.
  - Spaces are dropped from the input, which must then match `^[0-9]{8}$`. Every refusal (no pending reset, expired, voided, wrong,
    malformed) answers 403 `{"code":"invalid_code","message":"invalid_code"}` with the commit header, so a wrong entry is counted. The
    5th wrong entry sets `voided_at`.
  - A right entry sets `confirmed_session_id` and can be repeated in a later session while the code lives.
- R5 The set-up page shows the field when `app.my_second_step()` returns the new `reset_code_needed` boolean as true. That is the user's
  own state, and someone with the mailbox already knows it from the notice. ux-designer orders the mailed code and this one. Both come
  before any TOTP secret is shown or any passkey ceremony begins.
- R6 `[red]` `app.second_step_required()` is true while a reset is pending, even for a user the own-Person exemption covers. Someone who
  holds the mailbox of a reset account that has only its own Person then reaches only the set-up page, not the books.
- R7 The first method after a reset still skips the 24-hour hold. The read-out code now carries the operator's check into that
  enrolment.
- R8 **What the operator sees:** exit 0 and two lines on stdout. One is the existing line. The other is
  `read this code to them on the call: 1234 5678 (works for 30 minutes and 5 tries; if it runs out, reset again)`.
  - The code appears nowhere else: not on stderr, not in the operator log line, not in journald (the operator service's logging driver
    stays `none`, pinned by a test), and not in `deploy.log`.
  - Test: stdout carries the code exactly once, and the captured log stream has no run of 8 digits.
  - POLY-171 A7's "prints no … code" is replaced by this condition for the code alone.
- R9 `[red]` **Grants.** POLY-171 A8's privilege snapshot changes by exactly these entries:
  - `poly_auth` gets EXECUTE on `app.confirm_reset_code(text)`;
  - `poly_govern` gets the table privileges its definers use on `app.reset_code`.
  No other role (`poly_app`, `poly_auth`, `poly_worker`, `poly_operator`) holds any privilege on `app.reset_code`. Shown red by a
  planted extra grant. gate-check pins the new definer and the re-created reset definer, and the reset's body tripwire also names
  `app.reset_code`.
- R10 **A reset by hand-typed SQL.**
  - Through the definer (psql with `\bind`, since the exact-call check accepts only `SELECT app.reset_second_step($1)`), it is identical
    to the CLI. The code shows in psql's result, and psql's history keeps only the address.
  - Deleting factors by hand as a superuser is not a reset. It writes no `app.reset_code` row, so the first enrolment needs only the
    mailed code. That is the superuser's reach (R-1), not a gap in this control, and §7.5 forbids it.
  - Two resets of one user in one hand-typed transaction still roll back (POLY-171 review note).
- R11 **INFRA §7.5** (devops, in the build).
  - Step 4: the expected output gains the code line.
  - Step 5: once the person is at the set-up page and has entered the mailed code, read the code out. Never send it by text, email or
    chat, and never read it to anyone but the person you verified on the call you placed. If it runs out or is mistyped five times, run
    the reset again: that gives a new code and a new notice.
  - A new line: never remove a second step by hand in SQL; it skips the code.
- R12 **T-107 and R-37** (seceng, in the build).
  - T-107's mitigation gains the read-out code. Holding the mailbox, with or without the password, no longer gets the account after a
    reset.
  - R-37's residual narrows to: someone who passes the operator's identity check (a voice the operator mistakes, or a saved number that
    is no longer the person's) gets the code, and with the mailbox the account. The INFRA §7.5 check is the control for that residual.
    The Principal approves the new text (P1).

## 7. A passkey sign-in against POLY-170's ticket rule

- H1 `/passkey/generate-authenticate-options`, `/passkey/verify-authentication` and `/second-step/confirm-reset-code` carry no
  `hashes` mark. The route-policy test pins the exact set of `hashes: true` routes (the nine today), so adding or dropping one fails.
- H2 `[red]` on a planted fault. A passkey sign-in takes no ticket and is never answered busy. With every hash place taken, a button
  sign-in answers 200. A spy on `ctx.context.password` sees no call during a button sign-in; shown red by a planted `password.hash` call
  on the route. Any later change that hashes on these routes must add the mark in the same commit.

## Addendum A1: who reads `app.reset_code`, and the exact privileges (R6, R9, R4)

- A1.1 R6's read goes through `app.reset_pending()`. It takes no argument, returns whether a row exists for `app.current_user_id()`
  only, and answers false with no marker. It is owned by `poly_govern`, `SECURITY DEFINER`, with EXECUTE revoked from PUBLIC and granted
  to `poly_authz` alone. `app.second_step_required()` (owner `poly_authz`) calls it.
  - It is a read-only helper with no exact-call check, like `second_step_required()`. The catalog test that pins that set names it, and
    gate-check pins its owner and EXECUTE.
- A1.2 R9's snapshot entries are exactly these:
  - `poly_govern` holds SELECT, INSERT and DELETE on `app.reset_code`, and UPDATE on (`attempts`, `confirmed_session_id`, `voided_at`)
    only. A later reset replaces the user's row by DELETE then INSERT, so `code_hash`, `id` and `expires_at` are never updated.
  - FORCE RLS: the table's policies name `poly_govern` only.
  - `poly_authz` holds EXECUTE on `app.reset_pending()`; `poly_auth` holds EXECUTE on `app.confirm_reset_code(text)`.
  - No other role holds any privilege on `app.reset_code`, `app.reset_pending()` or `app.confirm_reset_code(text)`.
  - Shown red by planting, separately, SELECT on the table for `poly_app` and EXECUTE on `app.reset_pending()` for `poly_app`.
- A1.3 R4: a malformed entry (after spaces are dropped, not `^[0-9]{8}$`) answers the same 403 `invalid_code` and is **not** counted
  toward the five, since it can never be right. A test asserts that five malformed entries leave the code usable.

## Addendum A2: a viewer invitation stays pending until the invitee has a second step

- P1 `[red]` `app.accept_invitations` seats a viewer invitation at claim only for a user whose `second_step_at` is set. For anyone
  else it sets `claimed_at` and `claimed_user_id`, leaves `accepted_at` null and writes no membership row, as it already does for a
  manager or owner invitation.
  - Test: a new viewer who signs up has no membership row and a claimed, unaccepted invitation.
  - Test: an enrolled user who accepts is seated at once.
- P2 `[red]` `app.seat_claimed_invitations` seats claimed `viewer` invitations as well as `manager` and `owner` ones. It runs in the
  enrolling transaction, so the row and `second_step_at` commit together. Test: a first passkey and a first TOTP each seat the viewer.
  A failed or rolled-back enrolment seats nothing.
- P3 `[red]` The database backstop: the membership guard refuses an INSERT of any role, not only manager or owner, for a user without
  `second_step_at`, with 42501 `second_step_required`. The one exception is unchanged: the owner row on their own Person while
  `app.own_person_exempt` holds, and superuser fixtures. UPDATE keeps today's rule. Test: a viewer INSERT for an unenrolled user is
  refused with that SQLSTATE and message, and an enrolled user's passes.
- P4 `[red]` A pending invitee's session reads nothing of the entity. With the marker on that user's session, `poly_app` returns no
  row from the entity, its accounts or its memberships. The user's own Person reads normally, and web does not gate them, because
  V1's predicate counts membership rows only.
- P5 The inviter's own-Person exemption stays ended while the invitation is claimed and pending (`own_person_exempt` already treats a
  claimed, unaccepted invitation as live). A claimed invitation does not expire, and an owner can still revoke it. A revoked one is
  never seated (P2 re-reads `revoked_at`, as 0023 does).
- P6 **The 1 → 2 owner transition cancels a claimed, pending viewer invitation issued directly by the sole owner**, as it cancels a
  pending manager or owner one. An invitation applied through `app.apply_change` stays. The code already does this: 0023's revoke
  matches `issued_via = 'owner' AND accepted_at IS NULL` for any role. A pin test, not `[red]`: a pending viewer claim on an entity
  that gains its second owner is revoked, with its `invitation.revoked` audit row, and the invitee is not seated on a later enrolment.
- V1–V4 stay unchanged as the backstop for a viewer already seated who then has no second step: after an operator reset, or a row
  seated before this build. The fixture for V1, V3 and V4 is that viewer: seated, then reset. A new invitee who is still pending is
  not gated, and V3's walk also runs as one to show every route passes. **V5 narrows** to that window. Between an operator reset and the person's enrolment, RLS still returns a
  seated viewer's rows to `poly_app`, and web's gate (with R6) is what stops them. A second reader must check
  `app.second_step_required()` or the reset must un-seat them, which was not chosen.
- Addendum A1 stands as pushed: R6 reads through `app.reset_pending()`, the exact R9 privileges, and a malformed read-out entry is not
  counted.

## Addendum A3: how `app.my_second_step()` reads `has_password` (O4)

- A3.1 **Ruled: B, a generated column.** `public.account` gains
  `has_password boolean GENERATED ALWAYS AS (password IS NOT NULL) STORED`, declared as generated in the Drizzle schema so that
  drizzle-kit never diffs it away. `has_password` in `my_second_step()` is
  `EXISTS (account WHERE user_id = me AND provider_id = 'credential' AND has_password)`, the same test `anchor.ts` makes.
  - A is refused: it would give every `poly_govern` definer the scrypt hashes, for the sake of one boolean.
- A3.2 **Snapshot entry.** `poly_govern` holds `SELECT (user_id, provider_id, has_password)` on `public.account`, and nothing more on
  that table. `poly_auth`'s table-level SELECT, INSERT, UPDATE and DELETE are unchanged; its table-level SELECT covers the new column.
  No other role gains anything. Shown red by a planted `SELECT (password)` for `poly_govern`.
- A3.3 **Safe across BetterAuth's writes.**
  - BetterAuth names its columns on INSERT and UPDATE and never names this one. Postgres refuses any write to a generated column
    (428C9), so no path can set it out of step with `password`.
  - A `RETURNING *` or select-all only gains a boolean that BetterAuth's output mapping ignores (unmeasured; the suites below confirm
    it).
  - `pg_dump` and restore keep a generated column as generated.
  - The `account_80_password_changed` trigger fires on `UPDATE OF password` as before.
  - The builder confirms all this by running the existing sign-up, password-reset, change-password, link-social and unlink-account db
    suites green on the column.
- A3.4 `[red]` Tests:
  - a provider-only account gives `false`;
  - a credential row with a null password gives `false`;
  - an account with a password gives `true`;
  - a provider-only account that completes a password reset (which creates its password) gives `true` in the next read;
  - a direct `UPDATE … SET has_password = true` as `poly_auth` is refused with 428C9.

## Addendum A4: passkey answers in the build, the log field, and one RLS exemption

- A4.1 A refused assertion may leave its challenge usable until it expires. The rolled-back consumption is acceptable: a passing
  assertion needs the private key and user verification, and every retry stays under the sign-in limit. Pin, not `[red]`: a refused
  `/passkey/verify-authentication` clears the WebAuthn challenge cookie, and the challenge row's `expires_at` is at most 300 s after its
  creation.
- A4.2 `/passkey/verify-registration` renames only the library's 400 `FAILED_TO_VERIFY_REGISTRATION` to 400 `passkey_not_accepted`.
  A failed write (the library's 500, a database refusal or fault) stays a 5xx. Tests: K2's 400 as ruled; a planted failing passkey
  INSERT answers 5xx, with no passkey row and the grant not consumed.
- A4.3 `[red]` on a planted fault. `/passkey/verify-authentication` marks the request when any of its queries fails. When the mark is
  set, the answer follows this list, matched on SQLSTATE and the exact message, never on the class alone:
  - 42501 `method_on_hold` gives 403 `{"code":"method_on_hold","message":"method_on_hold"}` (B4);
  - 42501 `a passkey belongs to its own user` (a signed-in user presses the button with another user's passkey) gives 401
    `{"code":"passkey_not_accepted","message":"passkey_not_accepted"}` (B3);
  - 42501 `a passkey's counter never goes down` (two concurrent sign-ins with one key, or a cloned authenticator; one answer for both)
    gives B3's 401. The service also logs `passkey.counter_regressed` with `outcome: 'refused'` and `passkey_id`, and nothing else;
  - any other failed query, including 42501 `permission denied` from a missing grant and `a passkey is written under a user`, gives a
    500. Every case sets no session or handle cookie.
  Tests drive each listed refusal to its answer, and the counter case shows the log line. A planted REVOKE of a needed grant answers 500,
  and a planted failing write answers 500.
- A4.4 The log field is `passkey_id` in `packages/config/log.schema.json`, with `user_id`'s uuid pattern. It holds the passkey row's id
  only, never a credential id, public key or counter value. Tests: `log.test.ts`'s exact field list and `log-seceng.test.ts`'s
  every-field fixture include it, and a non-uuid value (a base64url credential id) is dropped from it. SECURITY §9's Logged list gains
  the passkey row UUID; Never logged is unchanged.
- A4.5 pgTAP 02 exempts `app.reset_code:for_all_policy`, with the reason in the entry: the table's one policy names `poly_govern` alone,
  and A1.2's grants limit each command. The exemption holds only while that policy's TO list is exactly `{poly_govern}`, pinned in the
  same test, and while A1.2's snapshot test passes.

## Addendum A5: a failed code send, and what the set-up dialog shows for each answer

- A5.1 `[red]` `/second-step/send-code` answers 502 `{"code":"mail_send_failed","message":"mail_send_failed"}` when, and only when,
  `senders.sendCode` throws. That point is reached only after the password or fresh-session check and the cap. The answer carries no
  commit header, so the challenge rolls back. Nothing else maps to this code.
- A5.2 The body carries nothing else: no provider text, address or error message. The service logs one event with the error's type and
  code only (C-33), never the address or the provider's message. When the provider answered, the event also carries the provider's
  HTTP status in the existing integer `status` field (100–599), as the other `mail.failed` lines do (SECURITY §9). It stays a 5xx so
  that alerting sees a mail outage.
- A5.3 Unchanged:
  - a send suppressed by the 3-in-15 rule or the 10-wrong rule answers the same 200 as a sent one;
  - the per-address cap answers 429 `mail_capped`;
  - no mailer answers 503 `mailer_unavailable`;
  - the hash cap answers 503 `AUTH_BUSY`;
  - the rate limiter answers its usual 429;
  - any other fault answers 500.
- A5.4 **What the set-up dialog shows.** Only the 502 says a send failed. No answer names a rule, a count or a time beyond the existing
  3-in-15 hint.
  - 200 (sent or suppressed) and 429 `mail_capped` both read as sent: the code step, "We've asked for a code to be sent…". The cap gets
    no line of its own, so the dialog never says which rule held a send back (§4.1).
  - 502 `mail_send_failed` gives `#email-not-sent`, with the password cleared.
  - 503 `mailer_unavailable` gives `#no-mail`.
  - 503 `AUTH_BUSY` gives the server-busy note (DESIGN 5.15, `SERVER_BUSY`); the password is cleared and the button held for 3 s.
  - Any other 429 gives the existing `TOO_MANY` line ("Too many attempts. Wait a minute and try again."); the password is cleared.
  - 403 `invalid_password` and 403 `recent_sign_in_required` keep their states.
  - A 500 or any other answer gives the dialog's generic error. It says nothing was changed, with no detail.
- A5.5 Tests:
  - a failing `sendCode` stub gives 502 with that exact body, no challenge row, and no log line carrying the address;
  - a database fault in the route still gives 500;
  - the suppressed 200 is unchanged.
  - e2e: each answer in A5.4 reaches its state, and `#email-not-sent` appears on the 502 alone.
- A5.6 **The passkey button's fault notice** (`login.html#passkey-unavailable`): "Sign-in isn't working right now. The problem is on
  our side, not with your passkey. Nothing was changed. Try again in a few minutes."
  - It is shown for any 5xx on either passkey request, and when the server cannot be reached.
  - It meets B3 and B7: one text for every cause, before or after an assertion. So it does not tell a verified key from an unchecked
    one, and it names no account.
  - "not with your passkey" is a reassurance, not a finding. It is allowed because the text is the same whether or not a key was ever
    checked.
  - It never appears for 401 `passkey_not_accepted` or 403 `method_on_hold`, and those never show it. e2e: a planted 500 and a
    network failure each show it, and B3's and B4's answers never do.

## Measurements before the build

- M1 (operator, with the Principal's go-ahead; read only): list staging's passkey rows as `user_id`, `device_type`, `backed_up`,
  `created_at`, with no key material. After the staging deploy, the Principal tries each of their keys with the button. A key that fails
  is removed from Settings and registered again. This does not block the ruling.
- M2 (backend, unit test): whether `/passkey/verify-authentication`'s 200 body carries `session.token` through `handleAuthRequest` today.
  If it does, B6 is `[red]`; if not, B6 is a pin.

## For the Principal (through the lead)

- **P1. Approve R-37's new residual.**
  - Mechanism: after a reset, enrolling needs the mailed code and the code the operator reads out on the call the operator placed.
  - Attacker's reach: someone who holds only the mailbox gets nothing. Someone who also passes the identity check, by a voice the
    operator mistakes or a saved number that has changed hands, gets the code, and with the mailbox the whole account.
  - Daily cost: none. A reset gains one read-out of eight digits, and a missed 30 minutes means a second reset call.
  - Stronger option: none at reasonable cost while there is one operator. A second channel (for example a code in person) does not
    exist for remote family.
  - Recommendation: approve.
- **Told, not asked: a hardware security key now needs a PIN** (K1, K6).
  - Mechanism: a passkey is the whole sign-in only if the key also checks the person.
  - Without the PIN, whoever finds the key signs in. Face ID, fingerprint and phone-PIN passkeys see no change.
  - A key with no PIN gets one set at registration. An old U2F-only key can no longer be registered (K7).
- **Told, not asked: the set-up offer asks for the password again for a first method** (O2). The sign-in's password check proves
  nothing a password thief cannot also pass. The mailed code is the real anchor, and it is asked for anyway.
