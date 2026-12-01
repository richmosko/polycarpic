# POLY-174: security review of the build @ e81d1f31 (seceng)

Read at exactly `e81d1f31`, qa's gate. Code, migrations and tests read; nothing run (seceng starts no container suite). "Red" =
shown red in `red-run.md` §2 by planting the fault; "red pre-build" = red only because the code did not exist yet.

**Verdict: pass, on condition of B1–B3.** All three are test-only. Nothing in the code fails a condition.

## Blocking (test-only; due before the merge)

- **B1 SC 7.17 is not shown red on its fault.** The test (`offers-signup.test.ts:70`) went red only because there was no worker
  job yet. Nobody planted a plaintext token in `mail_outbox.payload` or a log. Reach if it is blind: a later change that queues
  the token passes CI. A database or backup read then yields live links, and its reader signs up as the invitee at the invited
  role, owner included (T-95). Required: plant the token in the payload, and separately in a log line. Show both red, then restore.
- **B2 SC 7.14 (one dead-link answer) is not shown red on its fault** (`offers-api.test.ts:275`, red pre-build only). Reach if
  blind: one branch with its own text or status tells a link holder which case they hit (withdrawn vs another account's, C24).
  Required: plant one dead case with a different body, show it red, restore.
- **B3 `viewer-gate.spec` lost a check when it was rewritten.** The rewrite is right to let the pending invitee's own pages name
  their offer: D2/D3 and C6.5 allow it once they are signed in as the invited address. But the old case also proved that the
  dashboard data (`/dashboard/__data.json`) carried nothing of the shared entity. The new case checks only the entity list and
  the members route. Reach if it regresses: a pending, unseated invitee reads the entity's books through `?entity=<id>`. RLS
  would refuse it today. Required: add `/dashboard?entity=<sharedEntityId>` and its `__data.json` to the case. They must land on
  the invitee's own Person and carry no row of the shared entity. Show it red by planting a membership read that ignores
  `consented_at`/seating (or by seating at claim).

## Conditions → result → evidence

| Condition | Result | Evidence |
|---|---|---|
| SC 1.1–1.4 send, offer, resend, re-invite: owner, sole owner, step-up first, refusals in the DB | met | `0031_offers.sql:177-243` (`issue_invitation`, `issue_offer`: `recent_auth_ok` first, lock, owner, `effective_owner_count`, `already_member`, `not_higher`, own row); red 7.7, 8.2, 7.8, O1 |
| SC 1.5 withdraw: any owner, no step-up | met | `0031:245-266`; `tenancy` and `founder` was/now |
| SC 1.6 lower/remove withdraw offers | met | `0031:781-816` (`membership_85_withdraw_offers`, by address, claim or offer user); red 7.10 |
| SC 1.7 view: invitee only | met | `my_offers` `0031:410-430`; test SC C6.5 (`offers.test.ts:418`) |
| SC 1.8 Accept enrolled: address, live, step-up in the definer | met | `0031:303-368`; red 7.4, 7.5. Follow-up F1 (order) |
| SC 1.9 Accept unenrolled: consent only | met | `0031:336-340`; red 7.6 |
| SC 1.10 decline: invitee only, no step-up, final | met | `0031:371-406`; red 7.18 |
| SC 1.11 sign-up claims, never consents or seats | met | `accept_invitations` `0031:607-660`; `second-step-gates` P1 was/now |
| SC 1.12 sign-in claims nothing | met | `offers-signup.test.ts:285` |
| SC C2.1 / S2 direct raise refused, 42501 `raise_needs_offer`, poly_govern only | met | `0031:922-939`; red 7.1, 7.2, R8.19; existing raises moved to offers (red-run §3) |
| SC C2.2 claim ≠ consent; seat only consented | met | `seat_claimed_invitations` `0031:673-724`; red 7.3 |
| SC C2.3 expiry: claimed-not-consented expires; DB fixes 7 days | met | `issue_row` `0031:155-157`; `invitation_live` `0031:663-670`; red 7.12 |
| SC C2.4 issue via definer; poly_app loses INSERT/UPDATE | met | `0031:41`; red 7.9; pgTAP 02, 11 |
| SC C2.5 / R1.2 worker mints, hash only, frozen after send | met in code; **test B1** | `apps/worker/src/jobs/mail.ts:26-32`; `arm_invitation` `0031:270-300`; `invitation_set_once` `0031:886-919`; red R8.11 |
| SC C2.6 lower/remove withdraw, consented-waiting included | met | as 1.6 |
| SC C2.7 states recorded (declined, reason, cap stamp) | met | 0030 columns; set-once red; red 7.15 |
| SC C2.8 owner reader; claim columns revoked from poly_app | met | `entity_invitations` `0031:453-490`; `0031:42`; red 7.15, 7.9 |
| SC C3.1–C3.4 claim rule [P1] | met | sign-up token-only; `accept_offer` by address, token never an input; seat at enrolment, consented only |
| SC §4 caps 10/3/20/5/50, in `app.instance_setting`, fail closed | met | `0031:20-31` seed; no login-role grant (`0031:32-34`); `coalesce(…, 0)`; red 7.11 (sender, entity, address, accounts, race) |
| SC C5.1–C5.4 return: fixed keys, tab item, nothing on arrival, a sign-in does not count | met | `apps/web/src/lib/auth/reauth-return.ts` (field-exact `pendingOf`, 10 min, user id, read once, path written not read); red 7.16; the server's step-up red 8.2 |
| SC C6.1 signed out: same page, no DB read | met | `routes/invitation/+page.server.ts:6-8`; red 7.13 |
| SC C6.2 nothing named before sign-in as the invited address | met | the same; `my_offers` keys on the marker's address |
| SC C6.3 one dead-link text | met in code; **test B2** | `api/v1/me/offers/lookup/+server.ts` (one 404); `offers-api.test.ts:275` |
| SC C6.4 one send answer | met | `issue_row` branches only on membership; test SC C6.4 (`offers.test.ts:112`) |
| SC C6.5 invitee reader columns, names stripped and capped | met | `my_offers`; red R8.16 |
| SC C6.6 emails: fixed text, one link | met | `packages/mail/src/templates.ts:119-158` |
| SC §7 eighteen tests | 16 shown red; 7.14, 7.17 → B2, B1 | `red-run.md` §2 |
| SC §8 contradictions resolved | met | each row above |
| O1 multi-owner refused inside the definers | met | `0031:194`, `0031:224`; red O1 |
| O2 a mail-capped resend keeps a working link | met | `issue_row` `0031:134-141`; red O2 |
| O3 token only in a body; load never reads it | met | `invitation/+page.server.ts` (no `url`); `lookup/+server.ts`; `invitation/link.ts` (`replaceState`; Sign up via full load); red O3 |
| O4 cap note: EXECUTE poly_auth, re-checks the cap | met | `0031:493-524`, `0031:826`; red O4, O4 grant |
| O5 new-account cap on every path, one transaction, inviter lock | met | `claim_invitations` `0031:560-604`; red 7.11 accounts (6 cases across paths), race |
| O6 one client-address reader; unresolved never a shared bucket | met | `packages/auth/src/web/client-ip.ts`; `handler.ts:4`; `rate-limit.ts` (unresolved counts per account only); red O6 leftmost; corpus pinned equal to `getIPFromHeader` (red pre-build) |
| N1 a notice joins only the recipient's own invitation, same entity | met | `my_notices` `0031:527-552`; red N1 |
| N2 only while still owner | met | same, `member_role(...) = 'owner'`; red N2 |
| M1 link-shaped names replaced in mail | met | `templates.ts:102-105`; red M1 (9 cases). Follow-up F2 |
| E1 send-code without `emailVerified`; flag unchanged | met | `packages/auth/src/anchor.ts:58`; red E1; `second-step-flow` was/now |
| Item-3 held press `{id, intent}`, memory only, once, owner offer never accepted on arrival | met | `apps/web/src/lib/notifications/offer.ts:24-47`; unit tests `offer.test.ts`; not planted (F6) |
| Narrowed grant: poly_govern INSERT column-exact (8) | met | `0031:44`; red "seceng, 0031 grant"; pgTAP 06, 13 |
| `recent_auth_ok` EXECUTE to poly_govern | met | `0031:87`; `session-handle-pins` was/now |
| Caddy floor: `apk` minimum from signed repos, tied to base digest | met | `infra/caddy/Dockerfile:12`; `tests/infra/edge-static.test.ts` (six red mutations, base-digest tie @ 3556c41a) |
| Caddy XFF overwritten (O6 residual) | met | `infra/caddy/Caddyfile:41-43`; lint rule `caddy-xff`; `lint-caddy.test.ts:36-37` |

## Existing pins qa changed (red-run §3): read, none weakens a guard

Each change moves an assertion to the path that still reaches it, or flips one this loop ruled. The guard either keeps a test or
gains one in `offers*.test.ts`. The two I checked hardest:
- `role-raise-refusal` T1, T2, T10c: `second_step_required` became `raise_needs_offer` for poly_app. The second-step guard is
  still asserted as poly_govern (T10c), and R8.19 pins the trigger order. Sound.
- `second-step-flow` send-code with an unverified address: 403 became 200 (E1). It asserts one mail to the account's own
  address, one challenge, and `email_verified` still false. Sound.
- `viewer-gate.spec`: see B3.
- `passkey-offer.spec` waiting state now names the inviter, the entity and the role, with Decline. That is the approved flow
  (B6, C20, D3). Sound.

## Follow-ups (recorded, not blocking)

- **F1** `accept_offer` checks the row before the stamp (`0031:327-343`), the reverse of R3's "step-up, then target". Not a leak:
  the only rows it can tell apart are offers to the caller's own address, which `my_offers` lists anyway.
- **F2** M1's pattern does not cover a bare dotted IPv4 (`1.2.3.4`) or a digits-only dotted name. Whether mail clients link those
  is unmeasured. Add them to the corpus if any client does.
- **F3** Set `email_verified` at the first enrolment (it unlocks `/link-social` for password accounts via
  `requireLocalEmailVerified`): its own issue and seceng review, as the lead decided.
- **F4** Residual of O2, for the lead: someone flooding an address (3 a day from throwaway entities) makes a real first invitation
  read *Sent* while nothing is mailed that day. That needs an enrolled account and step-up per send.
- **F5** The rate limits live in memory and reset on a restart: accepted at one web process.
- **F6** The held press, the O6 corpus and C5.3 were not shown red by a planted fault. Each is backed by a server-side guard that
  was (step-up 8.2; leftmost-XFF O6), so a regression in them cannot skip a check.

## SECURITY edits in this push (v1.30.0)

§4.1 "What sign-up seats", "A viewer invitation waits for the second step" (consent, expiry, what an invitee sees) and the set-up
code's address bullet (E1). §4.2.1: the invite/offer row rewritten (definers, limits, token), new rows Withdraw and View/accept/
decline, the remove row's withdrawn offers. The C-15 note on `poly_govern`'s INSERT policies and `poly_app`'s invitation
privileges. C-80: the Caddy `apk` minimum.

## Conditions discharged (read at 23228c7f)

| Condition | Discharged by | Evidence |
|---|---|---|
| B1 SC 7.17 shown red on its fault | yes | `red-run.md` §2 rows "7.17, B1 payload" (a token-shaped string queued in the payload) and "7.17, B1 log" (the worker logs the token): each red, then restored |
| B2 SC 7.14 shown red on its fault | yes | `red-run.md` §2 row "7.14, 8.10, B2": a declined link still found by the lookup turns the one-answer case red (`declined: 200 … 404`). It plants a status difference rather than a body difference; the case compares status and body byte for byte, so either is caught |
| B3 dashboard data for an unseated invitee | yes | `viewer-gate.spec.ts` "B3: /dashboard?entity=<shared> and its __data.json …", with and without `joined=1`: no joined line, the switcher lists only their Person, and the page and its data hold neither the entity's name nor its id. Red on "the dashboard treats an offer as a membership" (`red-run.md` §2, B3) |
| D1 (architect's verdict) Accept, Decline and Withdraw take no entity lock for a row that is not the caller's | yes | `0031_offers.sql` @ 01c81394: `accept_offer` and `decline_offer` look the row up by id **and** the caller's address before locking; `withdraw_invitation` checks owner before the lock and again under it. Red before the fix (`55P03` instead of `not_found`, `red-run.md` §2 D1). Reach closed: an id from someone else's entity can no longer hold that entity's row lock (stalling its writes) or answer differently from an unknown id |

**Verdict: unconditional pass.** Follow-ups F1–F6 above stand as recorded; none blocks.
