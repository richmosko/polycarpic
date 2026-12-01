# POLY-174: seceng conditions for the build ruling (offers: invite, accept, role changes)

Written before the architect's ruling, which is built on it. Basis: `flow-proposal.md` v4, `design-conditions.md` (C1–C26, A1–A4),
POLY-129 `seceng-conditions.md` (S1–S14), `ruling.md` (R7a, A1), SECURITY §4.1–§4.2, and migrations 0002–0029 read at the branch tip
(`f002f4cc`). `[red]` = a test shown failing before the build. What was read in the tree is said so; the rest is tagged `(unmeasured)`.

## 0. Principal's acceptances: recorded

**[P1], [P2] and [P3] are recorded as accepted.** `process/DECISIONS.md` 2026-12-01, "Accept happens in the app behind Confirm it's
you" records all three: the new token rule (P1), "Email me the link again" dropped (P2), a check from the last five minutes counts
(P3). The POLY-129 issue's design-review comment says the same. Nothing below depends on an unrecorded decision. Not decided by the
Principal and not to be treated as decided: any risk acceptance raised at the ruling, and the cap values in §4 (lead decides per the
start comment; they are recommendations here).

## 1. Every drawn action against SECURITY §4.2.1 (who, step-up, what the database refuses)

Step-up = `app.recent_auth_ok()` true for this session (300 s, database clock), checked **in the same transaction as the write**.
For an owner action it is the first statement after the marker (as S13). For Accept it is checked **inside the accept definer** (C1.4).

| # | Action | Who | Fresh Confirm it's you | The database refuses |
|---|---|---|---|---|
| 1.1 | Send invite (address + role) | sole owner, enrolled | **yes** (matrix: "Invite a member … step-up") | non-owner (RLS), owner_count ≠ 1 (gate trigger, exists), unenrolled inviter (`require_enrolled_inviter`, exists), no fresh stamp, over a cap (§4), role not in the three, an address that is already a member of this entity, expiry other than created_at + 7 days |
| 1.2 | Send offer (member + higher role) | sole owner, enrolled; never on own row | **yes** (same row: a raise) | all of 1.1, plus: target not a member, role not above the member's current role, own row |
| 1.3 | Resend (live) | sole owner | **yes** (mints a new live link) | as 1.1/1.2; the old row is revoked in the same transaction |
| 1.4 | Re-invite / Offer again (expired or declined) | sole owner | **yes** | as 1.1/1.2 (a new invitation) |
| 1.5 | Withdraw | any owner of the entity (stays direct on multi-owner, §4.2.2) | no (removes, grants nothing) | non-owner; an accepted or already-revoked row |
| 1.6 | Lower / Remove (already built) | sole owner per S13 | yes (built) | as built, plus withdraws the member's offers (C2.6) |
| 1.7 | View offer (page, notice, banner, own row) | the account whose address the invitation was sent to | no (reads only) | any other account: the reader returns nothing (C6) |
| 1.8 | Accept, enrolled (page, notice, banner, own row: one definer) | the invited address, signed in | **yes**, inside the definer; P3's window counts | wrong address, dead invitation, no fresh stamp (42501 `step_up_required`) |
| 1.9 | Accept, not enrolled | the invited address | no: it records consent only; the first enrolment is the check (A4.3), and seating happens in the enrolment transaction | as 1.8 except the stamp; never writes `membership` |
| 1.10 | Decline (anywhere Accept is, and the waiting page) | the invited address | no (C22) | any other account; an accepted or revoked row |
| 1.11 | Sign up with an invitation held | token holder, no session | n/a | the existing token checks (`accept_invitations`), plus the new-account cap (§4.4); **claims, never consents** (C2.2) |
| 1.12 | Sign in with an invitation held | an existing account | n/a | signing in claims, consents and seats nothing (existing: definers act only on a user created in the same transaction) |

Matrix gaps the SECURITY edit closes (seceng's doc, after the ruling): Withdraw (owner, no step-up), View / Accept / Decline an offer
(invitee only; Accept step-up), and the "Remove a viewer or manager" row's note that it withdraws offers.

## 2. The database: direct raise, issuing, claim vs consent

- **C2.1 Direct-raise refusal (S2, owed from POLY-129).** A BEFORE UPDATE OF role trigger on `membership`, named to fire first
  (`membership_03_raise_needs_offer`), refuses any UPDATE where rank(NEW.role) > rank(OLD.role) unless `current_user = 'poly_govern'`:
  `RAISE EXCEPTION 'raise_needs_offer' USING ERRCODE = '42501'`. No superuser bypass in the trigger body except the migration-time
  rule the other guards use (`session_user` superuser and `current_setting('role') = 'none'`). Lowering is untouched.
  - Who may still raise: only `poly_govern`, and only through the existing `membership_raise_invited` policy (own row, to the role of an
    invitation claimed by that user and accepted in the same transaction). Seats stay `membership_seat_invited` / `membership_seat`.
  - Existing tests (grep, `f002f4cc`): raise-shaped `UPDATE … SET role` appear in `tenancy` (7), `second-step-gates` (2),
    `role-raise-refusal` (2), `founder` (1), `owner-transition` (1), and the `RAISE` helper (`tests/db/helpers/founder.ts`) is used in
    ten files. Which of those run as `poly_app` was not checked line by line `(unmeasured)`. Each raise **as `poly_app`** is rewritten
    to reach the role through an accepted offer (a fixture that issues and accepts, via the new definers), or becomes an assertion
    of `42501 raise_needs_offer`. `role-raise-refusal`'s `second_step_required` cases move to the `poly_govern` path (the guard stays
    as the backstop under the accept definer). No test is deleted to make the trigger pass; qa lists each change in the red run.
- **C2.2 Claim is not consent.** Add a set-once `consented_at` (or equivalent) to `invitation`. `app.seat_claimed_invitations()`
  seats only rows with consent; today it seats **every** claimed row at the first enrolment (0028), which would seat a new account
  that never pressed Accept (contradicts D5). `accept_invitations` (sign-up) claims only: it must not set `accepted_at` or write a
  viewer `membership` (its `v_enrolled` branch goes; an entity-less operator invitation is still accepted at once).
  What the change must keep and how the POLY-87/169 tests change:
  - `consented_at` is set only by the accept definer (C3.2), set once, never by sign-up, a provider callback, a magic link or the
    operator path. `poly_app` gets no write on it.
  - Everything else `seat_claimed_invitations` does stays: same transaction as `second_step_at`, entity locks first, raise-never-lower,
    the `no_change` audit row, skip revoked. Only the row filter gains "consented".
  - Tests that assert "sign up with a token, enrol, seated" (files that call the claim/seat path, by grep at `f002f4cc`:
    `auth-signup-invite`, `auth-signup-wrap`, `auth-new-user-step`, `second-step-gates`, `second-step-challenge`, `role-raise-refusal`,
    `owner-transition`, `operator-invite`, `worker-mail-jobs`, and e2e `passkey-fixtures.ts`; which of them assert seating was not
    checked line by line `(unmeasured)`) gain one Accept (consent) between sign-up and enrolment through the new definer. Each keeps
    its assertion; none is deleted or loosened.
  - Each such file also gains the negative twin where it applies: the same steps **without** Accept seat nothing (test 3 below).
  - The `claimed_at` expiry exemption moves to `consented_at` (C2.3); tests that rely on a claimed row outliving 7 days consent first.
  - qa lists every changed test in the red run with "was / now", so the review can see no assertion was weakened.
- **C2.3 Expiry.** A claimed row without consent expires at `expires_at` like an unclaimed one (flow B6); only a consented row waiting
  for set-up does not. Today any claimed row is exempt from expiry (`invitation_live` and the live index key on `claimed_at`); that
  changes. `expires_at` is set by the database to `created_at + 7 days`; a caller-supplied value is refused or ignored.
- **C2.4 Issue through a definer, not poly_app's INSERT.** One `poly_govern`-owned definer each for invite and offer (or one with a
  target kind), EXECUTE to `poly_app`, which checks every refusal in 1.1–1.4 inside the entity row lock, and **revoke `poly_app`'s
  INSERT on `invitation`**. The offer form takes a member's user id and resolves the address from `user.email` itself; the owner
  never sees or sends it. One live offer per member per entity: a new one revokes the old in the same transaction (A2.7).
- **C2.5 The token is minted by the worker at send time and stored nowhere in clear: required.** This is the built cancel-link
  pattern (`apps/worker/src/jobs/mail.ts` draws `randomBytes(32)` per send; `app.arm_hold_cancel(p_mail, p_hash)`, 0021, EXECUTE
  `poly_worker` only, stores the hash). For invitations:
  - The issuing definer writes the `invitation` row with **no** usable hash (a NULL `token_hash`, or a hash of nothing anyone holds)
    and an outbox row whose payload carries the invitation id and the two stripped names only. A row without its hash is not live
    and cannot be claimed or opened.
  - The worker draws 32 bytes, calls one `poly_worker` definer (`app.arm_invitation(p_mail, p_hash)`, same exact-statement guard as
    `arm_hold_cancel`) that sets `token_hash` for that outbox row's invitation, then sends the link. A retry after a failed send draws
    a new token and replaces the hash; once the provider accepts the mail (`app.mail_sent`), the hash is frozen (set-once from then).
  - The plaintext lives only in the worker's memory for one send attempt. Never in `mail_outbox.payload`, any other column, a log
    line, `web`, or page data. Resend and Offer again make a new row and a new outbox entry (C1.3); they never re-read a token.
  - **Attacker's reach, as required:** a read of the whole database (SQL injection in any role, a stolen backup, `poly_backup`)
    yields only hashes: no link to sign up with or open. Only the mail provider and the invitee's mailbox hold the link.
  - **Reach of the rejected option** (plaintext in `mail_outbox` until sent): that same read during the queue window, and any backup
    taken then for its whole retention (backups keep every table), yields live links. For a new-account invitation that is T-95:
    the reader signs up as the invitee with a password of their choosing, at the invited role, owner included. Not accepted.
  - `[red]` test 17 below covers it; add: an outbox row and its invitation read as superuser before the worker runs contain no
    43-character token and the invitation is not claimable; after the send the row holds only the hash.
- **C2.6 Lower and Remove withdraw offers (A2.4, R7a).** AFTER UPDATE OF role / DELETE trigger on `membership`, `poly_govern`, revoking
  every unaccepted invitation on that entity whose address is the member's (`lower(email) = lower(user.email)`) or whose
  `claimed_user_id` is the member, consented-waiting included, with reason *withdrawn*.
- **C2.7 States are recorded, not inferred.** Set-once `declined_at`, and a revoke reason set with `revoked_at`: withdrawn,
  replaced (resend/new offer), cancelled at 1 → 2 (existing transition; reason added), withdrawn by lower/remove. *Couldn't join*
  is a set-once stamp written by the sign-up cap refusal (C4.4). The owner's row is derived only from these columns.
- **C2.8 The owner reads pending rows through a definer** (A1.2): address, role, sent, expires, one status from §C2.7, nothing else.
  `poly_app`'s SELECT on `claimed_user_id` / `claimed_at` (0007) lets an owner see "this address signed up through the link but has
  not accepted", which the design does not show; revoke it unless the ruling names a reader that needs it (grep of `apps/web/src`,
  `packages/{tenancy,auth}/src` non-test: no use found).

## 3. The claim rule ([P1]) as it must be enforced

- **C3.1 A new account** claims only with its token, on every sign-up path (exists, 0025/0027). Claiming binds; it seats nothing.
- **C3.2 An existing account** accepts through one definer, e.g. `app.accept_offer(invitation_id)`: marker kind `session`;
  `lower(invitation.email) = lower(user.email)` of the marker user; unrevoked, not declined, not accepted, unexpired unless consented;
  `claimed_user_id` null or the marker user. Enrolled: `app.recent_auth_ok()` must be true, else `42501 step_up_required`, nothing
  written; then claim + consent + accept + seat or raise in one transaction (policies as built). Not enrolled: claim + consent only.
- **C3.3 The token is not an input to Accept.** The link page uses it only to find which invitation to show. A token held by one
  account never accepts for another (D4): the address check is the binding, not the token.
- **C3.4 Seat at enrolment** only for consented rows (C2.2), in the transaction that sets `second_step_at` (exists).

## 4. Caps and rate limits (values: recommendations for the lead)

Where: a settings table in the database (e.g. `app.instance_setting`, fixed key list, integer ≥ 0), seeded by the migration with the
values below, readable by the issuing and sign-up definers, writable by no login role (the operator's CLI, or POLY-173 later). Not web
environment variables: the caps must hold against code running in `web`, because they bound what the worker will mail.

| # | Cap | Recommended | Attacker's reach at that value |
|---|---|---|---|
| C4.1 | Invitations + offers + resends one user sends, rolling 24 h | **10** | A stolen owner session that also holds the second factor (every send needs step-up) mails 10 strangers a day from our domain. |
| C4.2 | Emails to one address from any sender, rolling 24 h | **3** | One recipient cannot be flooded by several throwaway entities; a 4th send answers the same "sent" and queues nothing `(design check: C25 asks the same answer)`. |
| C4.3 | Live invitations + offers per entity | **20** | Bounds the owner's list and the worker's queue per entity. |
| C4.4 | New accounts one user's invitations may create, lifetime | **5** (0 allowed) | A compromised owner seeds at most 5 identities. Checked in the sign-up definer under a lock on the inviter's `user` row; operator invitations (no inviter) exempt. Refusal `42501 new_account_cap`, distinct from `invitation_required` (D8 accepts that it tells the token holder the link is live). |
| C4.5 | Instance-wide invitation mail, rolling 24 h | **50** | Protects the mail provider's daily quota for sign-in and security notices `(unmeasured: our Resend plan's quota)`. |

A send over C4.1 or C4.3 answers "You've sent as many invitations as you can for now. Try again tomorrow." C4.2 and C4.5 answer as
an ordinary send. Rate limits (C26): opening a link, Accept, Decline and send each per account and per network address, one message.

## 5. The provider-only "sign in again" return (fix once for Lower/Remove and Accept)

- **C5.1 The fixed list**, keyed, never a free path: `entities` → `/entities`; `invitation` → `/invitation?offer=<uuid>` (a uuid only,
  validated by regex; never a token); `second-step` → `/settings/second-step` (today's target). Any other key, or none → `/`.
- **C5.2 The tab holds the pending action** (`sessionStorage`, as the set-up dialog's `poly-setup-resume` does), never the URL,
  `callbackURL` (route-policy fixes those targets) or provider state. The stored item holds only: the C5.1 key, the action name
  (`lower`, `remove`, `accept`), the target ids (entity, member, invitation: uuids), the role for a lower, the id of the user it was
  made for, and its creation time. Never a token, password, code, address, entity name or person's name.
  - It is read once and cleared on read; dropped on Cancel, after 10 minutes, and when the signed-in user's id differs from the stored
    one (that account lands on its own dashboard and nothing is resumed or shown).
  - The stored ids never act. The page re-reads the target from the server under the current session before it shows anything; if the
    target is gone or changed (member's role, invitation state), it shows the drawn "nothing was changed" line or `#unavailable` and
    applies nothing. Every value read back is validated (uuid regex, key in the C5.1 list, action in the fixed set); anything else
    drops the item.
- **C5.3** The return re-opens the action's own confirmation and performs nothing on arrival. **A sign-in does not count as Confirm
  it's you** (DECISIONS 2026-12-01, "An ordinary sign-in does not count as \"Confirm it's you\" at Accept"; read: only `app.complete_step_up` and
  the first enrolment write `recent_auth_at`). After any sign-in, the press of Lower, Remove or Accept opens Confirm it's you once:
  code, backup code or passkey; no password field for an account without one. The server's `step_up_required` refusal is what opens
  it; the page never decides from the stored item that a check has passed.
- **C5.4 Tests:** a stored item for another user id, older than 10 minutes, with an unknown key or a non-uuid id resumes nothing;
  a resumed press with no fresh stamp answers 403 `step_up_required` and writes nothing (`[red]`: the page skips Confirm it's you
  after a return); a target changed during the sign-in applies nothing.

## 6. What must not leak, and the uniform answers

- **C6.1 Signed out, any token** (live, dead or garbled): the same page, "You've been invited to Polycarpic" and the two cards. It
  reads nothing from the database, so it is not a liveness oracle and not a public door. Recommended over showing F4's text to a
  signed-out visitor; the dead-link text then appears after sign-in or as the sign-up refusal. (A deviation from F4 for the lead/ux.)
- **C6.2 Before signed in as the invited address** nothing names the entity, inviter or role: not the page, title, `<meta>`, page
  data, an error body, a redirect URL or a log line. Sign Up shows "Your invitation is ready" only.
- **C6.3 One text for every dead link** (C24): expired, withdrawn, cancelled, declined, replaced, used by another account, wrong
  account, garbled; same status code and same page, and the same for a stale in-app Accept ("no longer available"). Already joined
  by this account: "You've already joined <entity>".
- **C6.4 One send answer** with or without an account (C3, D1); the issuing definer's work does not branch on whether `user` has the
  address (it compares only against this entity's members). "Already a member" is the one exception; it confirms to an owner that a
  typed address belongs to a member, which C3 accepts.
- **C6.5 The invitee's reader** (in-app list, View offer) returns only rows sent to the caller's own address: id, entity name,
  inviter display name (stripped as S5, 80 chars), role, the caller's current role on it, expiry, status. Never other invitees, the
  inviter's address, or the token. A uuid for another account's invitation answers as a dead link.
- **C6.6 Emails** as C8–C10: fixed text, two stripped names, one link, the same for every address.

## 7. Tests shown red first (each with the fault that turns it red)

1. `poly_app` raise viewer→manager, manager→owner: `42501 raise_needs_offer`, row unchanged, no audit; lowering passes. Fault: no trigger.
2. `poly_govern` raise for an offer accepted in the transaction passes; for one accepted earlier is refused. Fault: trigger exempts nobody / policy loosened.
3. Sign-up with a viewer token then first enrolment, no Accept: no `membership`. Fault: today's `seat_claimed_invitations`.
4. Accept, enrolled, no stamp / 301 s / another session's stamp / future stamp: `step_up_required`, nothing written; 299 s passes. Fault: no check in the definer.
5. Accept by an account whose address differs, holding the right id: refused, nothing written. Fault: address check removed.
6. Unenrolled Accept writes consent and no `membership`; enrolment then seats. Fault: seat at consent.
7. Send without a stamp: 403 `step_up_required`, no row, no mail. Fault: route skips the check.
8. Offer to the same or a lower role, to own row, to a non-member: refused by the database. Fault: checks only in the route.
9. `poly_app` INSERT on `invitation` refused (privilege). Fault: grant left in place.
10. Lower and Remove each revoke the member's live and consented offers, reason withdrawn; their link gives the dead text. Fault: no trigger.
11. Each cap C4.1–C4.4 at N passes and N+1 refuses (C4.2 queues nothing yet answers "sent"); cap race: two parallel sign-ups at N−1 seat one. Fault: no cap / no lock.
12. Claimed-not-consented row expires at 7 days; consented-waiting does not. Fault: today's `claimed_at` exemption.
13. Signed-out `/invitation` with a live, a dead and a garbled token: byte-identical bodies, no DB query (spy). Fault: page resolves the token.
14. Dead-link matrix (C6.3): every case returns the same status and body. Fault: one branch with its own text.
15. Owner reader: manager and viewer get nothing; owner gets the six statuses; no `claimed_user_id` column. Fault: SELECT grant on invitation used.
16. Return key: an unknown key or a path in it lands on `/`; `invitation` with a non-uuid lands on `/`. Fault: free `next`.
17. No token in `mail_outbox.payload`, page data or logs after a send (grep the rows and captured logs for the 43-char token). Fault: plaintext in payload.
18. Decline by another account refused; Decline asks no stamp; a declined row cannot be accepted. Fault: decline by id alone.

## 8. Where the approved flow contradicts what is built

- `seat_claimed_invitations` seats without consent (C2.2); `accept_invitations` seats an enrolled viewer at sign-up without Accept.
- A claimed invitation never expires today (C2.3).
- `poly_app` may INSERT any invitation row with its own `expires_at` and `token_hash` (0003), so expiry, caps and "higher role only"
  are not the database's today (C2.3, C2.4).
- No declined state and no revoke reason: *Declined*, *Cancelled*, *Couldn't join* cannot be shown truthfully (C2.7).
- No accept path for an existing account (the definers act only for a user created in the transaction), and the claim is by token only (C3.2).
- `poly_app` can read `claimed_user_id`/`claimed_at` on its owners' invitations (C2.8).
- `poly_app` can still raise an enrolled member directly (C2.1; SECURITY §4.2.1 says so).
- The Confirm it's you sign-in-again path returns to `/settings/second-step` from every caller (`ConfirmItsYou.svelte`, `ProviderSettings.svelte`), and `safeNext` accepts any same-origin path (C5).
