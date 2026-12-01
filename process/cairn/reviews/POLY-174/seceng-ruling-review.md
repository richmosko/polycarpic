# POLY-174: seceng review of the build ruling (ruling.md @ 5cfa503d)

One batch, as asked. Tree claims read at the branch tip; not run. Six objections (O1–O6); O1–O5 block the build until the ruling
is amended. Everything not named here: no objection.

## Objections

- **O1 [blocks] The multi-owner gate does not fire inside the new definers.** `app.gate_owner_changes()` (0003) returns at once when
  `current_user IN ('poly_govern','poly_purge')`, and inside a `poly_govern`-owned definer `current_user` is `poly_govern`. So
  `issue_invitation` and `issue_offer` would insert on a two-owner entity; R1's "`_10_gate_owner_changes` fires" is true but it passes.
  Reach: one owner of a co-owned entity invites anyone, or offers owner to anyone, alone (T-26, A2.5).
  Required: both definers, after the entity lock, refuse when `app.owner_count(entity) IS DISTINCT FROM 1` with 42501 and the gate's
  exact message (so R2 maps it to `multi_owner`). `accept_offer` needs no such check (the 1 → 2 transition revokes direct rows).
  `[red]`: a two-owner entity, a fresh stamp, an invite and an offer each answer 409 `multi_owner` with no row and no outbox row.
  Shown red by removing the check.
- **O2 [blocks] At a mail cap, a resend must not kill a working link.** Step 5 revokes the address's live row (`replaced`) before
  step 7 decides not to mail. At the per-address cap that swaps a working, armed link for an unarmed one that is never sent.
  Reach: anyone enrolled sends three invitations a day to an address from throwaway entities. Each Resend by the real owner then
  silently destroys the invitee's link. Required outcome: when no outbox row will be written, no armed live row is revoked. The
  form is the architect's: for example, skip step 5 for armed rows at the cap. `[red]`: an armed live row, the address at its cap,
  Resend → the old token still opens and claims.
  - Residual for the lead (not blocking): the same flood makes a first invitation that day show *Sent* while nothing is mailed.
    It needs an enrolled account and step-up per send, and lasts at most a day.
- **O3 [blocks] The token reaches the server only in a request body.** R4's signed-in branch resolves `?token=` in the page load. That
  puts the token in SvelteKit's `__data.json?token=…` requests and makes the load a GET lookup door, against SECURITY C-01 ("the token
  reaches the server only in the sign-up request body"). Required: the `/invitation` load never reads `token`. The page script
  strips it from the address bar, then POSTs `{token}` (JSON, Part 1's Origin and content-type posture, rate-limited) to one route
  that calls `myOfferForToken` and answers `{id}`, `{joined}` or one dead answer. The browser's first request line still carries
  the query. Caddy drops it from logs (§9), and nothing else may log it. `[red]`: a signed-in GET `/invitation?token=<live>` gets
  the same response as `?token=<garbled>`, and no `__data.json` request carries `token`.
- **O4 [blocks] `note_new_account_cap` is granted to the wrong role and trusts its caller.** The auth service calls it, so EXECUTE goes
  to `poly_auth`, not `poly_app`; `web` gets no markerless write. It also must re-check, under the inviter's lock, that the cap is
  in fact reached. Otherwise it writes nothing. Reach as ruled: anyone holding the link (the invitee, or whoever it leaked to)
  marks the owner's row *Couldn't join* and sends the owner a notice while under the cap. `[red]`: called under the cap → nothing
  written; as `poly_app` → 42501 permission denied.
- **O5 [blocks] The new-account cap holds on every path that creates an account.** R1 puts it in `claim_invitations`. Required:
  password, Google, GitHub and magic-link sign-up each pass through it, and the count, the inviter lock and the `signup_user_id`
  write commit in one transaction. `(unmeasured: that every path calls claim_invitations in the same transaction as
  accept_invitations)`. `[red]` per path: at N−1 one sign-up passes; at N the next is refused with `new_account_cap` and no `user`
  row; two parallel sign-ups at N−1 create one account.
- **O6 The rate limiter's client address is the auth service's.** `rate-limit.ts` must take the client address through the
  same resolver as `packages/auth/src/handler.ts` (`getIPFromHeader`, IPv6 /64), never a new parse of `x-forwarded-for`. Reach
  otherwise: a client-supplied leftmost value gives each request a fresh bucket, and the per-address limit is gone. Test: two
  requests with different spoofed leading values from one client share one bucket.

## R7, point by point

1. Step-up inside `issue_invitation`, `issue_offer` and `accept_offer`: **agreed**, stronger than the route form. Fixtures need a stamp.
2. An unarmed row at the mail caps answers "sent" and expires: **agreed**, subject to O2.
3. `withdraw_invitation` for every owner, multi-owner included, no step-up: **agreed**. §4.2.2 keeps revoking direct.
4. Return to `/invitation/<uuid>`: **agreed**. C5.1's `invitation` key maps to it, a uuid only.
5. Rate limits 10 per account and 30 per address per minute, in memory: **agreed** for one web process. A restart resets them. Accepted at this size, subject to O6.
6. `signup_user_id` as the count, with the inviter row lock: **agreed**, subject to O5.

## Additions to R8

18. O1–O6 each with the `[red]` above.
19. S2 order: as `poly_app`, raising an unenrolled member answers `raise_needs_offer` (trigger 03 fires before 05), not
    `second_step_required`.

## Addendum A1 (ruling @ eb098c10): `app.my_notices()`: two conditions, then no objection

- **N1 The join is bound to the recipient, not just to the payload's id.** A row is returned only when the payload's invitation
  has `inviter_user_id` = the marker user **and** `entity_id` = the notification's `entity_id`. Otherwise the row is dropped, not
  answered with that invitation's names. A1's qa line "a payload naming another entity's invitation yields that invitation's own
  names" would leak another entity's invited address to this recipient. That test becomes: such a row is not returned.
- **N2 Only while the recipient is still an owner.** A row is returned only while `app.member_role(entity, marker)` = `owner` and the
  entity is unpurged. Reach otherwise: an inviter later lowered to viewer or removed keeps reading invitees' addresses and joiners'
  names on an entity whose pending list C1 now hides from them. Test: lower the inviter to manager → `my_notices()` returns none
  of that entity's rows; raise back by offer → they return.
- Everything else in A1 is agreed. Names come from the invitation, user and entity rows, never the payload. The strip-and-cap, the
  recipient-only `read_at` update under the existing RLS, and the 1–20 id bound all stand. Both N1 and N2 tests are `[red]`
  (shown red by removing the predicate).

## Answers to backend-174 (client address; link-shaped names in mail)

- **O6, form (B) agreed.** One shared `client-ip.ts` on `node:net` only. `web` gains no `@better-auth/*` and the two guards stay as
  they are. A corpus test pins it equal to `getIPFromHeader` (with `ipv6Subnet: 64`) on: one IPv4, one IPv6 (two addresses in one
  /64 give one key), IPv4-mapped IPv6, a multi-value `x-forwarded-for` with a spoofed leading value, whitespace, an empty header,
  garbage. Any disagreement fails the test. The O6 behaviour test stands: two spoofed leading values from one client share one bucket.
- **M1 A name shaped like a link never reaches the mail as text a client can turn into a link (C8, C9: exactly one link).** Plain
  text is auto-linked by most mail clients, and both names are chosen by the inviter: the entity name and their own display name,
  which may come from Google or GitHub. Left alone, an owner could put a second, clickable link of their choosing into mail sent
  from our domain. Required, in `packages/mail/src/templates.ts` only:
  - A name that contains `://`, `www.`, an `@`, or a dot-separated token ending in two or more letters (`evil.example`,
    `a.b.co`) is replaced in the mail by a fixed fallback. The subject and body then read "Someone invited you to an entity on
    Polycarpic" / "… offered you the <role> role on an entity". Wording to ux, kept in `wording.md`.
  - No defanging by look-alike characters, and no refusal at naming. The in-app pages render names as escaped text, so they keep
    the real name.
  - `[red]`: render each mail over a corpus of link-shaped names (including the scheme, `www.`, address and bare-domain cases, and
    the same after the control strip). Each rendered mail holds exactly one `http`, no `@`, and no domain-shaped token except our
    own origin. Shown red against today's template.

## E1 A password invitee cannot enrol (qa-174, measured in `apps/web/tests/e2e/offers.spec.ts`)

**Cause, read in the tree.** `/sign-up/email` leaves `email_verified` false (SECURITY §4.1, "What proves the email"). Then
`/second-step/send-code` refuses any account with `emailVerified` false: 403 `email_not_verified`
(`packages/auth/src/anchor.ts:59`). The first-enrolment code is the one thing that proves the mailbox, so such an account can
never enrol: flow B4 and criterion 2 cannot complete. Nothing in this loop caused it. Every password sign-up has had the defect
since the check was added, and Addendum 4 flagged "how a password account later becomes verified was not traced".

**Ruling: drop the `emailVerified` precondition on `/second-step/send-code`; change nothing else.**
- The check's purpose (SECURITY §4.1, "Only the current, verified address") is never to send the code to a *pending new*
  address. That case cannot arise: no login role can change `user.email` (`signup_email_fixed`, 0007), and `/change-email` is
  step-up (route-policy), which an unenrolled account cannot pass. The code goes to `user.email` as stored. That is the address
  the invitation token was issued to, the one the account was created with.
- What still holds: the password half of the anchor, the fresh-sign-in rule for a passwordless session, the per-address send cap
  (3 per 15 minutes), the code's session binding, its single use and its 10 minutes. `email_verified` is not set by this change;
  it stays false after a password sign-up (the existing pin stands).
- Attacker's reach: someone who signed up with a leaked link (T-95) can make Polycarpic send up to 3 codes per 15 minutes to the
  real address, and cannot enrol without that mailbox. This is A4's premise ("an account made from a leaked link … cannot
  enrol"), now actually true rather than true by accident. The mail also warns the real owner. No new door: the address is fixed and
  already received the invitation from us.
- Tests (`[red]` against today's anchor): a password sign-up through an invitation → send-code answers 200 and one mail →
  confirming the code enrols and seats the consented invitation (B4 end to end). The 4th send in 15 minutes is capped for an
  unverified account. `email_verified` is still false afterwards. A wrong password on send-code is still `invalid_password`.
- SECURITY §4.1's bullet is reworded at my doc edit: "Only the account's own address, fixed at creation; never a pending new
  address."
