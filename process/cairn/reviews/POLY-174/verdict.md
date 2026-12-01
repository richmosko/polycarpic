# POLY-174: architect verdict (build at e81d1f31)

Read at exactly e81d1f31, where qa's gate is green (`red-run.md` @ e81d1f31). I ran nothing; every result below is the test named, read against the ruling (`ruling.md` @ 8d5f7402 plus E1 @ 27675472). The visual leg is the lead's and ux's, and comes separately.

**Verdict: passes, with two non-blocking deltas (D1, D2) and one recorded debt (K1).**

| Axis | Result | Evidence (file:line at e81d1f31) |
|---|---|---|
| R8.1 refusals assert SQLSTATE and message, each with a positive case | pass | e.g. `tests/db/offers.test.ts:140` (42501 with the gate's message), `:163` (P0001 `not_higher`, the higher role goes); red-run §2 R8.11, where SQLSTATE alone passed a wrong build, was rewritten to the message |
| R8.2 step-up: no stamp writes nothing (row, membership, audit, outbox) | pass | `offers.test.ts:81`, `:175`, `:263` (301 s, future, other session; 299 s joins); `offers-api.test.ts:90`, `:326`; red-run 7.4, 7.7, 8.2 |
| R8.3 owner list: manager and viewer get 404 and an empty definer result | pass | `offers.test.ts:71`; `offers-api.test.ts:77`; red-run 7.15 |
| R8.4 same answer with or without an account, mail in both, also at the address cap | pass | `offers-api.test.ts:146` (byte for byte but the id); `offers.test.ts:112` |
| R8.5 S2 as poly_app with a marker, and poly_govern with no accepted row | pass | `offers.test.ts:527`, `:246`, `:543` (trigger first, invoker); red-run 7.1, 7.2 (trigger dropped; exempts nobody) |
| R8.6 R7a: lower, remove, raise withdraws nothing, consented row withdrawn, others untouched | pass | `offers.test.ts:554`, `:565`, `:581`; red-run 7.10 |
| R8.7 wrong account with the right id → not found, nothing written | pass | `offers.test.ts:276`; `offers-api.test.ts:347`; red-run 7.5 |
| R8.8 sign-up then enrolment without Accept seats nothing; with Accept, seats and notifies once | pass | `offers.test.ts:332`; `offers-signup.test.ts:242`, `:257`; red-run 7.3 |
| R8.9 expiry: claimed-unconsented refuses after expiry; consented still seats | pass | `offers.test.ts:347`; `offers-signup.test.ts:270`; red-run 7.12 |
| R8.10 every dead link gives one byte-identical answer | pass | `offers-api.test.ts:275`, `:347`; not shown red by a planted branch (red-run §2, "Not shown red": red before the build only) |
| R8.11 one link per mail, no token at rest, unarmed not claimable, arming frozen after send | pass | `offers-signup.test.ts:70`, `:96`, `:190`, `:206`, `:220`; plaintext-in-payload not planted (red-run, "Not shown red") |
| R8.12 caps N / N+1, offers and resends count, ended rows not live, parallel sign-ups | pass | `offers.test.ts:598`, `:614`, `:633`, `:650`; `offers-signup.test.ts` describe "five new accounts" (`:389`, `:430`); red-run 7.11 ×5 |
| R8.13 an accepted owner offer cancels the sender's other rows, never itself | pass | `offers.test.ts:368`; red-run R8.13 |
| R8.14 the return: bad key, path, non-uuid, stale, other account go nowhere; nothing applies on arrival; the press asks Confirm it's you | pass | `apps/web/tests/e2e/offers.spec.ts:302`, `:312`, `:328`; `apps/web/src/lib/auth/reauth-return{,-send}.test.ts`; red-run 7.16 (gap found and closed) |
| R8.15 `/invitation` signed out: same body for any token, no SQL, no token in data; no-store, no-referrer | pass | `offers-api.test.ts:564`, `:587` (O3, signed in); `offers.spec.ts:253`; red-run 7.13, O3 |
| R8.16 names lose control and bidi characters and stop at 80 | pass | `offers.test.ts:456`, `:853`; red-run R8.16 |
| R8.17 each security test shown red first or by removing its guard | pass, five exceptions | red-run §1–§2 (38 planted faults). Not planted: R8.10 dead-link branch, R8.11/7.17 plaintext payload, the held press, the client-ip corpus, SC C5.3's returned press (red-run, "Not shown red") |
| R8.18 O1–O6 | pass | O1 `offers.test.ts:140`, `offers-api.test.ts:191`; O2 `offers.test.ts:661`; O3 `offers-api.test.ts:587`; O4 `offers-signup.test.ts` "O4" describe (under the cap writes nothing; poly_app 42501); O5 the per-path cap cases and the parallel case; O6 `offers-api.test.ts:509`, `:526`, `packages/auth/src/client-ip-corpus.test.ts` |
| R8.19 S2 before the second-step guard | pass | `offers.test.ts:536` |
| R8.20 M1 and the unresolved bucket | pass | `offers-signup.test.ts:125`, `:152`, `:163`; `offers-api.test.ts:517`; red-run M1 (9 red) |
| E1 a password invitee enrols | pass | `offers-signup.test.ts:313`, `:323`, `:333`; red-run E1 (3 red) |
| A1 notices (N1, N2) | pass | `offers.test.ts:794`–`:853`; `offers-api.test.ts:428`–`:449`; red-run N1, N2 |
| A2 the send return lands on Entities with one line | pass | `offers.spec.ts:302`; red-run 7.16 |
| Lock order: issue (entity → sender's user row) against accept (user row → entity) | **D1**, not run | `packages/db/migrations/0031_offers.sql:189`/`:111` and `:321`/`:324` |
| own-Person exemption counts ended rows | **K1** (debt) | `0013_second_step_guards.sql` `app.own_person_exempt`, unchanged |
| Criteria 1–12 | hold | the table below |

## Deltas

- **D1 (non-blocking; fix in this loop if cheap, else file).** `app.accept_offer` locks the caller's `user` row, reads `entity_id` from **any** invitation id, and locks that entity `FOR UPDATE` before the address check (`0031_offers.sql:321`–`:324`). The send definers lock the entity, then the sender's `user` row (`:189`, `:111`). An owner who sends on entity A while their own other request accepts an id whose row is on A forms a cycle. Postgres aborts one transaction (40P01), so the owner's own request answers 500. A legitimate Accept can never name A: an owner holds no live row addressed to them on their own entity, because `already_member` refuses it and the 1 → 2 transition revokes the rest. So only a crafted id reaches the cycle, and only against the caller's own requests. The same early lock lets any signed-in account that knows an invitation id hold that entity's row lock for one short transaction (unmeasured). `decline_offer` takes the same early entity lock (`:385`–`:386`) but no user lock, so it forms no cycle. **Fix:** read `v_entity` with the address predicate (`lower(email) = v_email`), and lock the entity only when a row is found. One test: another account's id takes no lock (a concurrent `FOR UPDATE NOWAIT` on the entity succeeds).
- **D2 (record).** qa's list of what it could not run locally is not in any file I can read at e81d1f31 (`red-run.md` has no such section; the commit messages have none). The lead places it. The nearest record is red-run's "Not shown red by a planted fault" (five rows, summarised under R8.17).

## Known debt

- **K1.** `app.own_person_exempt` still counts a declined row, or a claimed but unconsented row past its expiry, on one's own Person as "about to be shared". It fails closed: second-step set-up stays required, and nothing is reachable that should not be. Reaching it needs an invitation on one's own Person, which only an enrolled owner can send. Aligning it with R1.1's live definition is a follow-up for seceng's review.

- **K2 (lead decision, 2026-12-01).** The role-offer-without-MFA states of ruling R4 and §UX (`invitation.html#offer-no-mfa`, `passkey-offer.html#offer-waiting`, `dashboard.html#offer-waiting`, the role-offer set-up subtitle) are not built as reachable. A member seated on the offer's entity without a second step holds a seat where `app.own_person_exempt` is false. So `app.second_step_needed()` (0027:478) is true, the sign-in gate holds them at Settings, and every /api/v1 call answers 403 `second_step_required`. `accept_offer`'s `setup` result still occurs for an **invitation** (the caller has no seat on that entity, e.g. a new account holding only its own Person). For an **offer** it cannot occur through web. The dead branch for the follow-up list is `accept_offer`'s not-enrolled path when the caller already holds a seat on the row's entity (`0031_offers.sql`, the `v_enrolled` false branch, reached only by SQL fixtures), and the screens' `offer-no-mfa` rendering. ux retires the drawings.

## Acceptance criteria (ticked in `POLY-174.md` with this evidence)

| # | Criterion (short) | Evidence |
|---|---|---|
| 1 | Invite after Confirm it's you; same answer; Already a member; the worker mints the link | `offers-api.test.ts:40`, `:90`, `:146`, `:168`; `offers-signup.test.ts:70`; `offers.spec.ts:61`, `:82` |
| 2 | Offer a higher role only; replaces; the database refuses the rest | `offers.test.ts:163`, `:175`, `:181`, `:190`; `offers-api.test.ts:205`; `offers.spec.ts:147` |
| 3 | Owner list statuses through the owner-only reader; Withdraw, Resend, Re-invite, Offer again | `offers.test.ts:486`, `:508`, `:202`, `:126`; `offers-api.test.ts:51`, `:77`, `:232` |
| 4 | New person: the same signed-out page, sign-up claims only, Accept then set-up seats | `offers-api.test.ts:564`; `offers-signup.test.ts:242`, `:257`, `:313`; `offers.spec.ts:94`, `:253` |
| 5 | Signed-in Accept everywhere; step-up or setup; wrong account refused; one dead text | `offers.test.ts:234`, `:263`, `:276`, `:294`, `:317`; `offers-api.test.ts:275`; `offers.spec.ts:147`, `:199` |
| 6 | S2: 42501 `raise_needs_offer`, poly_govern for an accepted row passes | `offers.test.ts:527`, `:246`; red-run 7.1 |
| 7 | Lower or remove withdraws open offers, waiting included; the confirm and result say so | `offers.test.ts:554`, `:565`; `offers-api.test.ts:391`, `:406` |
| 8 | Decline: no step-up, final, one notice; 7-day expiry; consented rows do not expire | `offers.test.ts:385`, `:398`, `:406`, `:347` |
| 9 | Caps and rate limits with the designed messages | `offers.test.ts:598`–`:661`; `offers-signup.test.ts` cap describe and note case; `offers-api.test.ts:480`, `:499` |
| 10 | Two owners: Invite and Offer unavailable; an owner offer cancels the sender's other rows | `offers.spec.ts:274`; `offers.test.ts:140`, `:368` |
| 11 | Provider-only return by a fixed list of keys | `offers.spec.ts:302`, `:312`, `:328`; `reauth-return{,-send}.test.ts` |
| 12 | Every new route registered; openapi regenerates | `apps/web/src/lib/api/openapi-contract.test.ts` (sixteen routes by name, strict bodies); `infra/ci/generated.json` freshness pair |
