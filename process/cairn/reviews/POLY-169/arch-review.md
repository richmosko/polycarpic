# POLY-169 architecture review

The build at 46e3b5a5 is checked against `ruling.md` @ d90b1397 (R1–R6, A1–A5) and seceng's conditions by id. The verdict table is the
lead's, and this file is its evidence.

**Verdict: no blocking finding.** Three low findings (F1–F3) are follow-ups or seceng's call. The rest are notes that need no change.

## What was checked

| Area | Result | Evidence |
|---|---|---|
| Paths | every changed file outside `process/` and `docs/` falls under a POLY-169d–h `paths` glob | `git diff --stat 90943df5 46e3b5a5` set against the five issue files |
| Layers | `passkey-sign-in.ts` imports `@poly/db/auth` (`currentClient`), as `anchor.ts` already does. `layers.json` gains `confirm_reset_code` → `anchor.ts` only. No web file imports the routing pool | `layers.json`; `packages/auth/src/passkey-sign-in.ts` 10–13 |
| 0027: owners | three `SET ROLE` blocks, each `CREATE OR REPLACE` by its existing owner, `CREATE` on `app` revoked at the end | see below |
| 0027: grants | exactly R9 and seceng A1.2, A3.2: `poly_auth` → `confirm_reset_code`; `poly_authz` → `reset_pending`; `poly_operator` → `reset_second_step`; `poly_app` → `my_second_step`; `poly_govern` → `reset_code` (S, I, D, U of three columns) and `account(has_password)` | `0027` 27–31, 467–471 |
| Fault mark | per request, keyed on the transaction's client (the async scope's); the first failure kept, with SQLSTATE and message | `routing-pool.ts` QueryFault, `note()`, `requestQueryFault()` |
| Fault mapping | an explicit list on SQLSTATE `42501` + exact text: hold → 403, not-theirs → 401, counter → 401 + `passkey.counter_regressed {passkey_id, outcome}`, anything else → 500 `sign_in_failed`; a library 5xx passes through | `passkey-sign-in.ts` `REFUSALS`, `signInAnswer` |
| K2 | only the library's 400 `FAILED_TO_VERIFY_REGISTRATION` becomes `passkey_not_accepted`; the `userVerified` backstop is in `afterVerification`; K3 `rk === false` is refused there | `passkey-sign-in.ts` `registrationAnswer`, `passkeyRegistration` |
| K4 | the user name is the email (the library's `resolveRegistrationUser`, code-read, `index.mjs` 97–106); the display name is the user's name; a query key other than `authenticatorAttachment` is refused | `passkey-sign-in.ts` `namedOptions`; `route-policy.ts` K4 line |
| Landing (A3, A5) | `/sign-in/social`: `callbackURL` and `newUserCallbackURL` are `/passkey-offer`; `/sign-in/magic-link` is closed to `email`, with `/passkey-offer` and `/sign-in` as targets; password sign-in, sign-up and the held page's code path use `offerPath()`; a passkey goes straight to `next` | `route-policy.ts` `FLOW_STARTS`; `sign-in/+page.svelte` 57, 106; `sign-in/second-step/+page.svelte` 23; `sign-up/+page.svelte` |
| Offer | device-local "Not now" (`localStorage`), never sent; `afterOffer` cannot loop; the page reads a count only | `lib/auth/passkey-offer.ts`; `passkey-offer/+page.server.ts` |
| Idle (I1–I3) | `expiresIn` 1 day, `updateAge` 1 hour; `enter_session` slides at ≤ 23 h to `LEAST(now()+24 h, created+30 d)`; clamp trigger `session_20_expiry_clamp` on INSERT or UPDATE OF `expires_at`, with existing rows clamped after it exists | `options.ts`; `0027` 505–577 |
| Read-out code (R1–R8) | code drawn in the reset's transaction, hash only, 30 min; `confirm_email_challenge` mints no grant without this session's confirmation; the row is deleted in `sync_second_step`'s first-method branch after the user write; the CLI prints after commit | `0027` 42–190, 192–280; `user-reset-mfa.ts` |
| Pending viewer (A2, P1–P6) | `accept_invitations` seats a viewer only when enrolled; `seat_claimed_invitations` covers viewer; `require_second_step_for_role` checks every INSERT | `0027` 285–408 |
| Vocabulary | no user-facing "second step" in `apps/web/src` `.svelte`, in web `.ts` outside tests, in `templates.ts` or in the CLI line. The two remaining hits are developer `throw`s at startup (`packages/auth/src/index.ts` 50, `second-step.ts` 24), unchanged by scope. Internal names unchanged. Pinned by `vocabulary-source.test.ts` | grep over `apps/web/src`, `packages/auth/src`, `apps/auth/src`, `packages/mail/src` |
| Gate | `hooks.server.ts` changes only the `ended=1` display hint on a dead handle; the two exempt paths unchanged | `hooks.server.ts` 82–86 |

## Findings

- **F1 (low; seceng's call; backend).** `packages/auth/src/anchor.ts`, send-code's catch: the `mail.failed` log line adds the provider's
  HTTP `status` when there is one. seceng A5.2 says "the error's type and code only". A status is a number and carries no address or
  provider text. seceng either accepts it into A5.2 or backend drops the field.
- **F2 (low; qa; follow-up).** `apps/web/src/vocabulary-source.test.ts` scans `.svelte` files and `templates.ts` only. Web `.ts` modules
  that hold display strings (`lib/auth/messages.ts`, `lib/auth/notice.ts`) are not scanned. None says "second step" today (grep), but
  nothing stops one from coming back. Widen the walk to non-test `.ts` under `apps/web/src/lib`, as a follow-up in the area umbrella.
- **F3 (low; seceng's call; backend).** `infra/postgres/gate-check.sql` pins `app.reset_code`, the two new definers and the reset's body,
  but not the clamp trigger `session_20_expiry_clamp`. The deploy gate pins the other second-step and session triggers, and I3 is the
  control that stops a service from lengthening a session. Add a check that the trigger exists and is enabled on `public.session`. It
  can go in this loop or as a follow-up.

## Notes (no change)

- `app.confirm_reset_code` does not itself refuse a user with `second_step_at` set (R1.6's wording). This is equivalent: the row is
  deleted in the transaction that sets `second_step_at`, and the route's anchor class answers 403 for an enrolled user.
- `app.reset_code.confirmed_session_id` has no foreign key (R1.6 named one, seceng R1 did not). Session ids are random uuids, so a stale
  id matches no later session.
- `/second-step/reauth`'s provider-only freshness (O4) reads the session's `createdAt` against the service's clock. `app.fresh_sign_in()`
  uses the database's. Both run on one box, so the skew is negligible.
- R6's "the picker shows `user.name`" is superseded by K4: the email, as built.
- `require_second_step_for_role` is owned by `poly_govern` (0013), as A2 records.
