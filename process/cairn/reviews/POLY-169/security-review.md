# POLY-169: seceng build review (POLY-169h)

Reviewed `46e3b5a59c2f7d0d0a24f35afec122d5c62f97c9` against `seceng-conditions.md` @ 567692c0 (K, B, O, V, I, R, H, P, A1–A5) and
`ruling.md` @ d90b1397. I read the code and did not run it. Running the suites is the gate owners' job: qa-169 reports e2e 151/151 and
db 1899 pass, 0 fail, 1 skip on this sha, and CI run 46386237791 is in flight. "Red shown" cites `red-run.md`.

**Verdict: approved, with one open item (F1) for qa before the verdict.** Every condition is met in the code. None of the existing
tests that changed was loosened.

## Migration `0027_passkey_sign_in.sql` and its grants

| Item | Met | Where |
|---|---|---|
| K5 unique credential id, fails on duplicates | yes | `0027:18-20` (constraint; no dedupe) |
| A3 `has_password` generated; `poly_govern` SELECT on that column only | yes | `0027:21, 30` |
| R1 code: 40 bits from five uuid bytes, mod 10^8; hash `sha256(code‖':'‖id)`; 30 min; returned once | yes | `0027:91-99` |
| R2 pending until the first method, deleted only there | yes | `0027:96-98` (a reset replaces it), `0027:270-274` (deleted where `second_step_at` is set, then seats) |
| R3 no grant while pending unless confirmed in this session | yes | `0027:178-180` (`IS NOT TRUE` fails closed on a row with no session) |
| R4 / A1.3 `confirm_reset_code`: exact call, marker, 5th wrong voids, malformed not counted | yes | `0027:113-146` |
| A1.1 `reset_pending()`: no argument, own user, EXECUTE for `poly_authz` only | yes | `0027:105-108, 467, 470`; gate-check line 25 |
| A1.2 / R9 table: forced RLS, one policy for `poly_govern`, no TRUNCATE, SELECT/INSERT/DELETE plus three-column UPDATE | yes | `0027:25-32`; A4.5's pgTAP 02 exemption with its `TO` pin |
| R9 EXECUTE: reset `poly_operator`; `confirm_reset_code` `poly_auth`; `my_second_step` `poly_app`; PUBLIC revoked | yes | `0027:467-471`; `definers.json`; gate-check pins; grant snapshot red by plant |
| R6 gate true while a reset is pending | yes | `0027:499` |
| V1 any membership row, no role list | yes | `0027:478-484` |
| P1 viewer seated at claim only if enrolled | yes | `0027:327-332` |
| P2 viewers seated in the enrolling transaction | yes | `0027:346-375`, called at `0027:274` |
| P3 INSERT of any role refused for the unenrolled, 42501 `second_step_required` | yes | `0027:390-403` (the role early return is on UPDATE only) |
| O4 / R5 / A2 `my_second_step()`: `has_password`, `reset_code_needed`, `invitations_waiting` (a count, no entity) | yes | `0027:459-462` |
| I2 slide at 23 h left to `LEAST(now+24h, created+30d)` | yes | `0027:546-555` |
| I3 clamp trigger on INSERT and UPDATE OF `expires_at`; existing rows clamped | yes | `0027:563-576` |
| Ends with CREATE on `app` revoked | yes | `0027:578` |

## The sign-in service

| Item | Met | Where |
|---|---|---|
| K1, K6 resident key and user verification required | yes | `options.ts:215` (the library then requires UV on both verify paths) |
| K2 backstop, K3 `rk === false` refused before the write | yes | `passkey-sign-in.ts:38, 40` |
| K4 only `authenticatorAttachment` passes as a query; display name is the user's | yes | `route-policy.ts:220`; `passkey-sign-in.ts` `namedOptions` |
| A4.2 only the 400 renamed; a failed write stays 5xx | yes | `passkey-sign-in.ts:76-79`; red by plant |
| B3, B4, B6 one refusal, held after verify, no token in the 200 | yes | `passkey-sign-in.ts:105-122` (success body `{user}` only), `afterVerification` hold check |
| A4.3 fault list, matched on SQLSTATE and exact text; anything else 500 | yes | `passkey-sign-in.ts:91-121`; `routing-pool.ts:132, 177` record the first failure, kept per transaction, never logged; red by plant |
| A4.4 `passkey.counter_regressed` with `passkey_id` and `outcome` only | yes | `passkey-sign-in.ts` regressed branch; `log.schema.json` uuid pattern |
| B5 options route rate-limited; R4 route rate-limited | yes | `options.ts:22` |
| B3 challenge cookie cleared on a rolled-back sign-in, no other cookie | yes | `handler.ts:84-108` |
| R4 commit only on the counted 403 | yes | `handler.ts:78, 96` |
| H1, H2 no `hashes` on the passkey routes or `confirm-reset-code` | yes | `route-policy.ts:50` and the passkey rows unmarked; `hash-limit.test` H2 red by plant |
| I1, I2 one day; refresh at an hour | yes | `options.ts:123-124` |
| O4 provider-only Confirm it's you: the code, plus a sign-in under 300 s | yes | `reauth.ts:144-152` (an account with a password must send it) |
| A5.1–A5.3 `mail_send_failed`: send only, no commit header, type and code plus provider status | yes | `anchor.ts:80-92` |
| R4 route: spaces dropped, 8 digits, one 403 with the commit header | yes | `anchor.ts:107-115` |
| Ruling A3 / A5 magic-link and provider targets closed and service-set | yes | `route-policy.ts:150-154` |
| R8 two lines to stdout, code once; logging driver `none` | yes | `user-reset-mfa.ts`; `operator-reset.ts` (a reset that returns no code rolls back); `test_cli.py` pins |

## Web

| Item | Met | Where |
|---|---|---|
| Gate, its order and the two exempt paths unchanged; `ended=1` only on a dead handle | yes | `hooks.server.ts:82-85` (the only change); `/passkey-offer` is not public (`public-routes.ts`), so it is gated |
| B2, A5.6 outcomes told apart by status and code only; an unknown answer reads as our fault | yes | `apps/web/src/lib/auth/passkey-sign-in.ts` `passkeyRefusal` |
| Offer page reads only the caller's own state; a count of invitations | yes | `routes/passkey-offer/+page.server.ts` |
| I6 no timer, socket or stream | yes | `keepalive-source.test.ts` (each banned form planted); `keepalive.spec.ts` (25 h, planted case kept) |
| V3 route walk, after password, Google and GitHub | yes | `viewer-gate.spec.ts`, red by plant (the redirect switched off) |

## Tests

- **Existing tests changed:** I read all four tables in `red-run.md` (slice 1, slice 2, ruling A2, slice 3). None is loosened.
  - Each change follows a ruled change in behaviour: the one-day clock, the read-out code, a pending viewer, the offer landing, the
    closed magic-link body, B4's 403 and the new wording.
  - Assertions on status, session and cookies are kept where an answer changed (`auth-method-hold` R3.10.x).
  - `safe-next` and `sign-in-flow` now pass the offer first, and still assert that `next` is followed.
  - The one removal, `second-step-gates` C2, is replaced by V1's opposite cases.
- **The S12 note:** the origin check is no longer reached on `/sign-in/magic-link`, because its body is closed first. It is still tested
  on `/sign-in/email` and `/request-password-reset`. Acceptable.
- **F1 (open, qa):** slice 3's second batch was written against the built screens and none of it was seen red. Three of its cases are
  security-bearing, and each needs a red run by plant before the verdict, the plant reverted and the tree shown clean:
  - (a) `#email-not-sent` must not show on a 429 `mail_capped` or a 403 `invalid_password`. Plant: map either answer to that state.
  - (b) `#passkey-unavailable` must not show on 401 `passkey_not_accepted` or 403 `method_on_hold`. Plant: map 401 to `fault`.
  - (c) after a reset, the dialog must not offer a method until the read-out code is confirmed. Plant: skip the `confirm-reset-code`
    call. The database's R3 still refuses the grant, so this case shows that the page sends no ceremony without it.
  - The A5.1 db case also needs its red by plant: stub `senders.sendCode` to throw with the `try` removed, so that the 500 appears.

## After the reviewed sha

- **Design fixes (`git diff 46e3b5a5 cd8c87dc -- apps/web`):** CSS, two icons, the banner's markup and an unnamed passkey shown as
  "Passkey". Nothing I reviewed changes, and neither does the SECURITY edit. The passkey name is still rendered as escaped text, and
  the banner still names no entity, owner or inviter.
- **Architect's F3, ruled: pin the clamp in this loop.** I3 makes `session_20_expiry_clamp` the bound on a session's life, and every
  other second-step and session trigger is pinned.
  - `infra/postgres/gate-check.sql` (backend) adds `('public.session', 'session_20_expiry_clamp')` to `trig`, the same row with
    `app.clamp_session_expiry()` to `trig_fn`, and `'BEFORE INSERT OR UPDATE OF expires_at'` to `trig_def`. It also adds
    `('app.reset_code', 'reset_code_no_truncate')` to `trig`.
  - A test (qa): the gate fails, naming the trigger, when it is dropped, disabled, or bound to another function.

- **F1 closed** (`red-run.md` @ fe4ba03f, "Security-bearing cases…"). Each plant went red and was restored, with `git status` shown:
  - (a) `#email-not-sent` on any refused send but the real 502;
  - (b) the fault note on 401, and on 403;
  - (c) `confirm-code` sent with the read-out code unconfirmed, or after a refused one. No method appears under the plant, because R3
    holds in the database, so the case is asserted on what the page sends;
  - (d) A5.1 answering 500 with the `try` removed.
  O4's no-password field and V3's set-up page data were added and also shown red by plant.
- **F3 verified:** `gate-check.sql` @ 91cce5c2 carries the four entries as ruled. `tests/db/gate-check` covers the trigger dropped,
  disabled, rebound and narrowed to INSERT, and `reset_code_no_truncate` dropped and disabled: 6 of 6 green, and all 6 red with the
  rows taken out.
- **Later delta (`git diff cd8c87dc 93f57e4e -- apps/web`):** the phone layout, the "Add the app" label, and Done going straight to
  `next`. Nothing I reviewed changes.
  - The third tab flag, `poly-setup-done = '1'`, is bare, never read by the server, and cleared when Sign in or Sign up opens. It only
    skips the offer page; the server's gate still sends a gated user to the set-up page.
  - `pastOffer` runs through `safeNext`, and its unit test covers off-origin targets.
  - `hooks.server.ts` is untouched.
- **Verdict stands: approved, with nothing open.**

## Not in scope here

- The SECURITY edit (C-03, §4.1, T-107, R-37, §9) lands in the same stage, as a separate commit.
