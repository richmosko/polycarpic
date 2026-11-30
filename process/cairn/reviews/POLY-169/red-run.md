# POLY-169 red run (qa-engineer, POLY-169d)

## Slice 1 (migration 0027)

Tests: `e05d0c3d` (everything but the viewer gate) and `b2e0b7b1` (the viewer gate alone, **on hold**: a design question is open, so those
cases may change). Run on the base's product code: only documents and tracker files differ from `90943df5`. No build commit existed.

### Privilege snapshot (R9)

- Captured at `88e894bbbfedd62a519f877929ba0a29b0abdd61` with `pnpm vitest run -c tests/db/vitest.config.ts tests/db/zz-capture
  --disableConsoleIntercept`, a temporary test printing `grantSnapshot` of a freshly migrated clone; deleted after the run. `tests/db/helpers/grants.ts`
  was edited from that output.
- The three roles of POLY-171 A8: no difference from `BASE_GRANTS`. `AUTH_BASE_GRANTS` (`poly_auth`) is new, from the same run.
- Ruled additions, as literals: `RESET_CODE_GRANTS` (`poly_govern` EXECUTE on `app.confirm_reset_code(text)`, and DELETE INSERT SELECT UPDATE
  on `app.reset_code`) and `AUTH_RESET_CODE_GRANTS`. R9 does not list poly_govern's table privileges one by one; the four are what R1, R2 and
  R4 make its definers do. Column-level grants in their place would fail the test.
- The planted-grant [red] on `app.reset_code` cannot be shown failing for its own reason before the table exists (42P01 today). It is shown
  at build green.

### What is red, and why

One full run of `tests/db` (1808 tests): 119 failed. 46 of those were the harness: no web build in a fresh worktree (`ops-status`,
`ops-hardening`, `web-server*`). After `pnpm --filter @poly/web build` those files ran 81 tests: 80 passed, 1 skipped. The other 73 are below.

| Condition | File | Red | Failing line |
|---|---|---|---|
| I2, I5(d), AC 7, I3, I5(e) | `enter-session-slide` | 8 | expiry 604800 s where at most 86401 is wanted; an entry with 23 h 5 m left rewrites the row; a day idle is accepted; the migration leaves 7-day rows |
| I2 (web side) | `session-handle-enter` 2, `auth-refresh` 1, `auth-session` 1 | 4 | the slide goes to 7 days; a session idle 24 h 1 m resolves |
| K5 | `auth-second-step` | 3 | the second row is accepted; no unique constraint; the migration succeeds over duplicates |
| R1, R2, R9, R10 | `second-step-reset` | 12 | the definer returns `true`; `app.reset_code` absent (42P01); snapshot adds nothing |
| R3, R4 | `second-step-challenge` | 14 | the mailed code alone answers `true`; `app.confirm_reset_code` absent (42883) |
| R9 | `auth-service-grants` 1, `pgtap` 2 (both `08_poly_auth_grants`), `pgtap-membership` 1 (the same file, unplanted) | 4 | poly_auth gains nothing |
| R9 pins | `gate-check` | 9 | the body plant passes the gate; the eight definer plants find no `app.confirm_reset_code` |
| R9 table | `matrix` | 1 | `app.reset_code` is not in the unlisted list |
| R1 (return type) | `second-step-lock` 1, `worker-mail-jobs` 2 | 3 | a boolean where eight digits are wanted |
| O4, R5 | `second-step-screens` | 4 | `has_password` and `reset_code_needed` absent |
| R1.6 order | `auth-method-hold` R3.10.4 | 1 | `/second-step/confirm-reset-code` answers 404. **Green only with slice 2** (the route) |
| I1 | `packages/auth/src/options.test.ts` (unit, run alone) | 1 | `expiresIn` 604800. **Green only with slice 2** (`options.ts`) |
| V1, V2, R6 (held) | `second-step-gates` | 4 | `second_step_required()` false for a viewer and for a pending reset; the predicate names two roles |
| V4 (held) | `last-method-guard` | 5 | a viewer's last passkey is deleted; `/two-factor/disable` answers 200; for the app, only the commit-time flag check stops a bare DELETE |
| V2 (held) | `second-step-screens` | 1 | `needs_a_method` false for a viewer |

Pins, green on the base by design: I5(a), (b), (c) at the database; AC 7's daily use to the 30-day cap; R10's double-reset rollback.

### Existing tests changed, for seceng to check none was loosened

| File | Change | Condition |
|---|---|---|
| `enter-session-slide` | rewritten. N1's cases are kept in the new numbers: no write when nothing moves forward, settle at the cap, never wait on the row lock | I2, I3, I5 |
| `session-handle-enter` T1/T2 | 7 days and the 6-day window become 24 hours and the 23-hour window | I2 |
| `auth-session` 7-day idle | becomes 1-day idle, from a real sign-in, no hand-set expiry | I1, AC 7 |
| `auth-session` 30-day cap | the fixture writes `expires_at` before `created_at`, and now asserts the expiry is ahead, so only the cap can refuse | I3 (the clamp would turn it into an expiry test) |
| `auth-refresh` day 6 | slides to at most one day | I2 |
| `helpers/auth-service` `age()`, `helpers/handle` `sessionWithHandle` (30 days or older) | two writes in that order, same reason | I3 |
| `second-step-reset` three cases | `true` becomes eight digits | R1 |
| `second-step-reset` POLY-171 A8 | "no grant changes" becomes "exactly the ruled entries"; the older planted-grant case is kept | R9 |
| `second-step-lock`, `worker-mail-jobs` | `true` becomes the code; `worker-mail-jobs` also asserts the mail does not carry it | R1 |
| `auth-method-hold` R3.10.4, `helpers/mail` `enrol()` | enrolment after a reset sends the read-out code first | R3, R1.6 |
| `options.test` session windows | 7 days and 1 day become 1 day and 1 hour | I1, I2 |
| `gate-check` | one definer and one body needle added | R9 |
| `auth-service-grants`, `pgtap/08` | `confirm_reset_code` added (26 becomes 27) | R9 |
| `matrix` | `app.reset_code` joins the unlisted tables, with its cover | R9 |
| `second-step-screens` columns | nine becomes nine in order, then the two new ones in either order | O4, R5 |
| `second-step-gates` C2 "viewing never forces enrolment" (held) | **removed**; V1's cases replace it with the opposite answer | V1 |

## Slice 2 (the sign-in service)

Run on the same product code as slice 1 (`tests`, documents and tracker files are all that differ from `90943df5`). No build commit of
slice 2 existed; the slice 1 build was not in the tree.

### Red, and why

| Condition | File | Red | Failing line |
|---|---|---|---|
| K1, K4 | `auth-route-policy` | 2 (+ `K1/B1` below) | `residentKey: 'preferred'`; the display name is not the user's name |
| K2, K3 (refusal) | `auth-route-policy` | 2 | a UV=0 registration and an `rk: false` one answer 200. The `credProps` request itself passes on the base: the library already asks |
| B1, K6 | `auth-route-policy` | 1 | `userVerification: 'preferred'` |
| B3 | `auth-route-policy` | 11 | three different codes; UV=0 signs in (200) |
| B4 | `auth-route-policy` | 4 | the hold reads as `AUTHENTICATION_FAILED` 400 |
| B5 | `auth-route-policy` | 1 | the sixth call answers 200 |
| **B6 (M2: present)** | `auth-route-policy` | 1 | the 200 body through `handleAuthRequest` contains the session token. Marked `[red]` |
| R4 route | `auth-route-policy` 3, METHOD path list 2 | 5 | 404; the route is not in the list |
| R3 at HTTP | `second-step-flow` | 1 | after a reset the mailed code alone answers 200 |
| O4 | `step-up-reauth` | 4 | 400 `invalid_request` where a password-less account sends no password |
| I2 | `auth-refresh` | 2 (+ the day-6 case of slice 1) | a request with 23 h 30 m left writes; with 22 h 59 m it writes 7 days |
| R1.3 `callbackURL` | `provider-callback` 6, `provider-linking` 4 (both TLS runs), `route-policy-shape` 1 | 11 | lands on `/` |
| R8 | `second-step-reset` | 3 (A7/R8, the printed code, the image dispatcher) | one line of output, no code |
| K1, I1, I2 config | `options.test` (unit) | 2 | no `authenticatorSelection`; 7 days |
| H1, B5, R4 class | `route-policy-shape.test` (unit) | 4 | 53 routes; no `confirm-reset-code`; the options route is not limited |

Pins, green on the base: O2's four direct calls; O3's no stamp from a passkey sign-in; O4's first-method send inside and after 300 s;
O4's "an account with a password cannot leave it out"; AC 3's button sign-in; I5(a) at `/api/auth`; K3's three accepted forms.

- **H2 planted fault:** `hash-limit.test` "H2 planted fault" adds a `password.hash` before-hook on `/passkey/verify-authentication`: the spy
  sees it and the answer is 503. Without the plant, 200, no call, no ticket. Both cases stay in the suite. The H2 cases run the real handler
  and options over BetterAuth's memory adapter, with `@poly/db/auth`'s transaction wrappers replaced by stand-ins (unit, no Postgres).
- **O2 planted fault:** with `hooks.before` removed, the same password-only session gets 200 registration options; the case stays.
- **R8 box side:** `python3 tests/infra/ops/test_cli.py`, 26 of 26 green. Both new cases are pins (the logging driver is `none`; nothing the
  wrapper writes carries the code). No fault was planted in the compose files, which are not qa's.
- `packages/auth` lint (the three touched files), `scripts/layers/check.mjs` and `@poly/auth` typecheck: clean.

### Further existing tests changed

| File | Change | Condition |
|---|---|---|
| `helpers/providers` `LOGIN_TARGET` | `/` becomes `/passkey-offer` (`provider-callback`, `provider-linking` read it) | R1.3 |
| `route-policy-shape` | 53 routes become 54; the anchor list gains `confirm-reset-code` | R4 |
| `auth-route-policy` METHOD list | gains `POST /second-step/confirm-reset-code` | R4 |
| `second-step-reset` A7 success line | one exact line becomes two exact lines; the image-dispatcher case gains the code checks | R8 |
| `helpers/webauthn` | `register` and `assert` take options (UV off, `credProps`, origin, RP ID, bad signature); the defaults are unchanged | K2, K3, B3 |

### Measured on the way, for seceng

- A **refused** passkey assertion does not use up its challenge: the request's transaction rolls back, the consumption with it, so the same
  challenge cookie can be tried again until it expires (`withSignInTx`, base code). B3's "already used" case is therefore written as a
  challenge a successful sign-in used.
- The magic link's `callbackURL` is not pinned by the service (`auth-mail-flows` still lands on `/`): R1.3 sends magic-link sign-ins to the
  offer "through the pinned `callbackURL`", and no service test here asserts that for the magic link.

## Slice 1, revised for the ruling at `90eaa8fe` (seceng A1, A3; ruling addenda A1, A2)

Run on the same base product code, after the slice 2 commit (`ac7aee54`).

| Change | Condition | Now red, and why |
|---|---|---|
| A malformed read-out entry is **not** counted. The `178bb4a1` case that counted it is replaced; the route case is split | seceng A1.3 | `app.confirm_reset_code` absent; the route 404 |
| `RESET_CODE_GRANTS`: `poly_govern` DELETE INSERT SELECT on `app.reset_code`, UPDATE on three columns, EXECUTE on `confirm_reset_code` and `reset_pending`, SELECT on `account.has_password`. Replaces the table-level UPDATE | A1.2, A3.2 | the snapshot adds nothing yet |
| Holders of the table and the two definers across every poly role, with the two planted grants | A1.2 | 42P01 / 42883 |
| `app.reset_pending()` behaviour; its catalog row beside the other read definers; eight gate plants | A1.1 | 42883; the gate plants find no function |
| `has_password` as a generated column: catalog, 428C9, true after a password reset | A3.1, A3.3, A3.4 | column absent (42703); the field absent |
| A planted `SELECT (password)` for `poly_govern` is seen (pin) | A3.2 | green on the base by design |
| `my_second_step()` has twelve columns, `invitations_waiting` third among the added | ruling A2 | columns absent |

Ruling addendum A2's tests are in the next section.

## Slice 1, ruling addendum A2: a viewer invitation waits for the second step

Written after backend's slice 1 build (`8a20b465`), so shown red against the base's **schema**: the run set `POLY_DB_MIGRATIONS` to a copy
of the migrations with `0027` taken out of the journal (a scratch copy, nothing tracked changed). `second-step-gates`, `provider-signup`,
`auth-signup-invite`, `owner-transition`: 128 run, 23 red, each because the base seats a viewer at claim, leaves viewers out of the gate,
or lacks the new column or definer. On the build: `second-step-gates` and `provider-signup` 75 of 75, `auth-signup-invite` and
`owner-transition` 53 of 53.

| New `[red]` | Condition | Failing line on the base |
|---|---|---|
| a first passkey and a first authenticator app seat the viewer | P2 | no membership, `accepted_at` null |
| the pending invitee reads nothing of the entity (claimed through `accept_invitations`) | P4 | one entity row is read |
| a viewer INSERT for an unenrolled user, as `poly_govern` | P3 | the insert succeeds |
| `invitations_waiting` counts 2 | A2 | column absent |
| viewer sign-up by password, Google and GitHub leaves the claim pending | P1 | seated at sign-up |

Pins, green on both: P1's enrolled acceptor seated at once; a revoked claim seats nothing. P6's pin fails on the base only in its control
(the base has already seated the viewer).

**Held cases (`b2e0b7b1`).** Unchanged, and green on the build. Their viewer is seated by a superuser fixture, which A2 allows ("through
a reset or a fixture").

### Existing tests changed by A2 and by the build's schema

| File | Change | Condition |
|---|---|---|
| `auth-signup-invite` replay, race, condition 6 (both routes), condition 24 | a viewer claim is pending: no membership, `accepted_at` null, landing on the own Person | A2, P1 |
| `owner-transition` R7b (both), T-R5b (both) | pending claim in place of a seat; T-R5b's unrevoked twin now enrols and must then seat | A2, P1, P2 |
| `owner-transition` T-R7b (i) | the raise that waits behind the sign-up now revokes its pending claim | P6 |
| `pgtap/05` C15 (three), POLY-88 control | claimed, not seated; the control checks the claim instead of the seat | P1 |
| `pgtap/05` C31 | a fixture first sets `b1.accepted_at`, which acceptance no longer sets, so "cannot move it once set" still tests that | P1 |
| `pgtap/04` | 19 truncate triggers become 20 | R1 (`app.reset_code`) |
| `provider-linking` O-6 refresh | the row is aged to 12 h left, not 5 days: the refresh is due at 23 h or less | I2 |
| `second-step-reset` A1.2 holders, POLY-171 planted case | the table's owner `poly_owner` is left out of the holder list; the planted case filters the ruled additions | A1.2, R9 |

`auth-provision-person`, `operator-invite`, `auth-new-user-step` and `pgtap/13_provider_invitation`, which A2 lists as changing, pass on
the build unchanged: none of their cases seats an entity viewer at sign-up (read from the run, not case by case).

## Rulings A3 and A4, and what the slice 2 build changes on purpose

These cases were written after the build (`d00ef930`), so none has a red run on the base. A3's targets and A4's status codes differ from
the base by the same code paths the slice 2 table shows red.

| Case | Where | Condition |
|---|---|---|
| the mailed link's two targets; a client-sent target or extra key is 400 `body_refused` and mails nothing | `auth-route-policy` A3, `route-policy-shape.test` | ruling A3 |
| a bad attestation signature gets K2's answer, writes nothing, leaves the grant live | `auth-route-policy` K2 | ruling A4 |
| B4's answer sets only the cleared challenge cookie (B3 already compared the set) | `auth-route-policy` B4 | ruling A4 |
| a wrong read-out entry is counted through the route; malformed ones are not | `auth-route-policy` R4. A4 names `second-step-challenge`; the route cases are in `auth-route-policy`, which boots the handler, and are not repeated | ruling A4 |

| Existing test changed | Change | Condition |
|---|---|---|
| `auth-method-hold` R3.10.1 (two) and R3.10.5 | a held passkey's refusal was 400 `AUTHENTICATION_FAILED`, is 403 `method_on_hold`. Status, session and cookie assertions are kept | B4 |
| `auth-second-step`, `auth-signup-wrap`, `auth-signup-invite`, `operator-invite`, `provider-callback`, `provider-linking`, `auth-route-policy` | `callbackURL` dropped from the `/sign-in/magic-link` body, which is now closed to the address | ruling A3 |
| `auth-mail-flows` | the followed link lands on `/passkey-offer` | ruling A3 |

**For seceng:** the S12 case still sends an off-origin `callbackURL` to `/sign-in/magic-link` and asks only for a refusal. Since A3 it is
refused as an extra key (`body_refused`), so for the magic link it no longer reaches the origin check; `/sign-in/social` is likewise
closed. The origin check itself is still tested on `/sign-in/email` and `/request-password-reset` (`provider-routes`).

## Late conditions on the slice 2 build: seceng's fault list, registration 5xx, the challenge pin, `passkey_id`, pgTAP 02

| Case | Where | Shown red |
|---|---|---|
| a failed passkey write on `/passkey/verify-registration` stays 5xx and is not renamed | `auth-route-policy` K2 | by plant (the `statusCode === 400` test removed from `passkey-sign-in.ts`, then restored; `git diff` empty): the 500 carried `passkey_not_accepted`, as `c0b19b76` did |
| fault list: a late hold 403; another user's key 401; a lower counter 401 and one `passkey.counter_regressed` line with `passkey_id` and `outcome` alone; a failing write, a revoked grant and a name change 500 | `auth-route-policy` fault list (6) | by plant on `d701f5f8` (the fault branch switched off, as at `c0b19b76`; restored, `git diff` empty): five red (late hold 401 not 403; no counter line; write, grant and rename 401 not 500). "Belongs to its own user" stays green there, as on `c0b19b76`, which answered 401 to everything: it pins the listed answer. On `e287304a`, before the status fix, all six answered 400 |
| the challenge row expires within 300 s and a refusal clears the cookie | `auth-route-policy` pin | a pin (seceng accepts the reusable challenge) |
| `passkey_id` declared; a base64url credential id is dropped from it | `config` `log.test`, `log-seceng.test` | written after `0dc8c5c2`; 52 of 52 |
| `app.reset_code:for_all_policy` exempt, with its `TO` list pinned to `poly_govern` | `pgtap/02` (5 per-reason entries, was 4) | seceng's ruling; pgTAP 56 of 56 |

At `d0768bfe` (backend's status fix `d701f5f8` and the cases above), the full `tests/db` run: 1897 tests, 0 failed, 1 skipped.

The three counter, hold and ownership cases use the database's own refusals, with no stand-in text: a superuser statement runs at the
moment the service sends the counter `UPDATE` (another user's key needs none). The write, grant and rename faults are planted.

## Slice 3, first batch: what does not depend on the wording

Run on `03068ba6`: backend's slices 1 and 2 in the tree, none of frontend's slice 3. `pnpm --filter @poly/web exec playwright test
viewer-gate sign-in-passkey passkey-offer keepalive --project=chromium`.

| Spec or test | Result | Why |
|---|---|---|
| `sign-in-passkey` (5) | red | no "Sign in with a passkey" button |
| `passkey-offer` (2 of 3) | red | no `/passkey-offer` page: the sign-in goes to the dashboard |
| `passkey-offer`, a gated user | green | the gate answers for any path, a missing page included |
| `viewer-gate` (6) | green | the gate is `hooks.server.ts` unchanged over `0027`'s predicate. **Shown red by plant** (the gate's redirect switched off in `hooks.server.ts`, then restored; `git status` clean for it): the password walk and both provider walks fail; the two open walks stay green. A run on the base schema is not possible: the service refuses a database behind its image |
| `keepalive` (3) | green | pins. The planted `setInterval(() => fetch('/'))` case, which stays in the suite, shows the 25 hours see a keep-alive |
| `src/keepalive-source.test` | green, 12 of 12 | I6's pin; each banned form is a planted case in the suite |
| `src/vocabulary-source.test` | 2 red, 1 green | 24 lines in `.svelte` files and 8 strings in `templates.ts` say "second step"; the planted case passes |

- **A data request's redirect** is Kit's JSON form (200, `{"type":"redirect"}`), not a 303 status; the walk reads it as the 303 V3 names.
- `/settings` itself redirects to the set-up page without `setup=1`; the walk calls a redirect the gate's only when it carries it.
- `second-step.spec` C1's negative matcher now covers the new words too.
- Not written yet, waiting for the wording inventory: the offer's set-up dialog and O3's held passkey, `second-step.spec` O4 and the read-out
  field, `sign-up.spec`'s sentence, the existing specs that wait for `next` after a password sign-in, and the string changes in `mail.test`,
  `jobs.test`, `auth-pages-137.test`, `worker-mail-jobs` and `second-step-reset`.

## Slice 3, second batch: against the built screens

Run on the branch with frontend's slice 3 (`caa1940f`, then `7b004be4` for the signed-out note). The whole browser suite: **151 passed**.
The whole db suite: **1899 passed, 1 skipped**.

The new cases in this batch were written against screens already built, so they were not seen red first: `setup-dialog-states` (A5.4 and
the post-reset flow), the A5.6 fault cases, the offer's states in `passkey-offer`, the two sign-up landings and the A5 mail-failure db tests.

First run on the built screens: 135 passed, 10 failed, 6 not run. No product defect: each failure was a spec behind the build, or a
missing limiter slot.

### Existing tests changed, with what changes each

| Test | Change | Condition |
|---|---|---|
| `sign-in-flow` (2), `safe-next` (4), `second-step-held` specs 3 and 4 | pass the offer with "Not now" (`pastOffer`, which first asserts the offer), then assert the same destination. In `safe-next` the off-origin cases would otherwise pass without ever following `next` | R1.3 |
| `providers.spec` sign-up | lands on `/passkey-offer`, plain offer, not the set-up page | ruling A5 |
| `providers.spec` sign-up and no-provider texts; the "or" divider now on Sign in only | DESIGN's current words and the passkey button above the divider | DESIGN 5.16 |
| `second-step-reauth` T10 by passkey | "no authenticator app on the page" becomes "Add authenticator app is offered" | the Settings row under the last required method |
| `support.ts`, `second-step`, `second-step-misc`, `auth-busy`, `providers` | button and message names say multi-factor authentication | vocabulary (DECISIONS 2026-11-30) |
| `mail.test`, `jobs.test`, `auth-pages-137.test`, `worker-mail-jobs`, `second-step-reset` | the same wording; R8's code line is unchanged | `mfa-inventory.md` |
| `route-policy-shape`, `helpers/providers` | the new-account target is `/passkey-offer` | ruling A5 |
| `tests/db/web-server` "a random handle", `deploy-real/1-web-served` "a random handle" | a dead handle's redirect carries `ended=1`; the db test also pins that a request with no handle does not. The test was behind: DESIGN 5.16 asks for the flag | DESIGN 5.16 |
| `deploy-real/1-web-served` B38 | the new Settings heading. `deploy-real` was not run locally; CI runs it | vocabulary |

### The leaked Postgres containers

Each Playwright run left its `poly83-qa-*` container up. Two causes: `playwright.config.ts` set no `gracefulShutdown`, so Playwright
SIGKILLed the server's process group and `serve.ts`'s SIGTERM handler never ran; and a throw while seeding skipped `stop()`. Measured:
one container up after the run before the fix, none after each of the three runs since. Fixed with `gracefulShutdown: SIGTERM`, and in
`serve.ts` a `process.on('exit', stop)` with signal handlers registered before the seed. The throw path is not separately exercised.

### Security-bearing cases of this batch, each shown red by a planted fault (seceng F1 and the lead's list)

Planted with Edit in the product source, run on the tree at `6566842e` (product code: `cd8c87dc`), then restored. `git status` after the
last restore showed only the two test files this batch changes (`setup-dialog-states.spec.ts`, `vocabulary-source.test.ts`). The same
cases passed without a plant just before (`setup-dialog-states`, 11 of 11).

| Guard | Planted fault | Result under it |
|---|---|---|
| A5.4, F1 (a): `#email-not-sent` only on 502 `mail_send_failed` | every refused send goes to that state | 7 red: 429 `mail_capped`, 503 `mailer_unavailable`, 503 `AUTH_BUSY`, another 429, 403 `invalid_password`, 500, a 502 with another code. The 200 and the real 502 stay green |
| A5.6, F1 (b), B3: the fault note never on 401 | 401 `passkey_not_accepted` reads as `fault` | B3/B4 case red: "Sign-in isn't working right now" where "wasn't accepted" belongs |
| A5.6, B4: never on 403 | 403 `method_on_hold` reads as `fault` | B3/B4 case red at the held key |
| R5, F1 (c): no method before the read-out code is confirmed | the `confirm-reset-code` call skipped | post-reset case red: the page sent `/second-step/confirm-code` with the read-out code unconfirmed. No radio appeared even so: the database's R3 grants nothing, so the assertion that catches the page is the one on what it sends |
| R5: a refused read-out code stops the step | the refusal ignored | post-reset case red: `confirm-code` was sent after the refused read-out code |
| O4: no password field on a password-less account | the offer page passes `hasPassword={true}` | O4 case red at step 1, one password input |
| V3, P4: the set-up page's data names no shared entity | the page's load returns `qaPlant: 'Shared Co'`. A literal: no page reads entity rows yet | V3 walk red on the data |
| A5.1, F1: a failed send is 502 | the `try` around `senders.sendCode` removed (db) | A5.1 red: `[500, '']`; A5.2 red: no `mail.failed` line. A5.3 (a database fault stays 500) stays green |

One restore needed a second edit: the V3 plant's first restore did not match, so it stayed in the tree through the next browser run
(none of whose three cases reads that field). It was restored before the later runs and before any commit.

The O4 browser case is new here: the batch above had none. The post-reset case now also asserts what the page sends while the read-out
code stands unconfirmed. `vocabulary-source` also reads the non-test `.ts` under `apps/web/src/lib` (architect F2); shown red with
"second step" planted in `lib/auth/messages.ts`, restored.

### The deploy gate's two new trigger pins (architect F3, ruled in by seceng; `91cce5c2`)

`tests/db/gate-check`: `session_20_expiry_clamp` dropped, disabled, bound to another function, and re-created on INSERT only;
`reset_code_no_truncate` dropped and disabled. 6 of 6 pass on `91cce5c2`'s gate. With its added rows taken out of `gate-check.sql` (Edit,
then restored; `git status` clean for it), all 6 are red: the gate answers `gate: pass`.

### AC 1, a seated viewer after an operator reset, the whole way through (`viewer-gate.spec` "AC 1")

Added after the screens were built, so shown red by plant. Without a plant: `viewer-gate.spec` 7 of 7. Each plant by Edit, then restored;
`git status` after the last showed only the spec.

| Planted fault | Result under it |
|---|---|
| `hooks.server.ts`: the gate switched off | red: the reset viewer is not sent to the set-up page (the sign-in rests on `/passkey-offer`) |
| `hooks.server.ts`: the gate keeps holding `/entities` after the enrolment | red at "reaches next": `/settings/second-step?setup=1&next=%2Fentities` |
| `0027`: the reset also deletes the viewer's membership (a lost seat) | the plant cannot run: the database refuses it, `42501 permission denied for table membership`. So the case's two seat assertions (the read as `poly_app`, the membership row) have not been seen red |

`app.reset_second_step` is run as `poly_operator`; the user, their first passkey and their seat are superuser fixtures, and the password
hash is copied from the seeded user's.

### After a set-up, Done lands on `next` (`viewer-gate.spec`, ux-169's ruling; `93f57e4e`)

| Guard | Red how | Result |
|---|---|---|
| "AC 1": Done lands on `next`, not the offer | on `9a22f820`, before the fix | red: rests on `/passkey-offer?next=%2Fentities` |
| first set-up by authenticator app: the same | on `9a22f820` | red, the same |
| the same case: a later sign-in in the same tab still gets the offer | plant on the fix: the sign-in page no longer clears the flag (Edit, then restored) | red: the sign-in lands on Entities, no offer |

Two defects in these new cases, fixed before the last push. The first set-up case ran `openSetup` before the gate's own dialog had
opened (passed alone, failed once in the full run): it now waits for the dialog, as `second-step.spec` does. And "AC 1" called the
reset's database function by name, which `pnpm lint` refuses outside `operator-reset.ts` (POLY-87 R5); it now runs
`polycarpic cli user reset-mfa` as `poly_operator` and reads the code from its output. The two gate plants above for "AC 1" were run
before that change.

### Choices a ruling did not spell out

Settled by ruling addendum A1 as it now reads: `app.confirm_reset_code` returns boolean; with no marker it refuses 42501
`no user in context`; the route strips spaces; a malformed entry is not counted (see the revision above).
