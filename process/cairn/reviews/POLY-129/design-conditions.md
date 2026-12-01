# POLY-129 — seceng design conditions: the invitation experience

What each screen, email and endpoint may show or accept. Written before the design, for ux-129 and the Principal. SQL-level
conditions come at the ruling. Each condition has a number (C1…); the ones the Principal decides are marked **Principal: D1…**.

## What exists today (the facts these rest on)

- An invitation is bound to **both** its token and the address it was sent to: claiming needs the token and an account address
  that matches (letter case ignored). Both are checked at sign-up today.
- Claiming runs only during sign-up. No route lets a signed-in account claim an invitation yet; that route is new here.
- A claimed invitation for someone without multi-factor authentication stays pending and seats them when they set it up
  (POLY-169). A raise to manager or owner for a seated member without it is refused, not held (POLY-91).
- An invitation expires after 7 days unless claimed; a claimed, pending one does not expire. An owner can revoke both.
- The "An invitation is waiting" page and banner may name the entity and the inviter, and nothing else (approved 2026-11-30).

## 1. The owner's invite dialog and members list

- **C1. Only owners see pending invitations.** Managers and viewers see no pending row, no count, no address. The API refuses them
  the same list.
- **C2. What an owner sees per pending invitation:** the full address they typed, the role, the date sent, and a status:
  *Sent* (expires on date), *Accepted, waiting for multi-factor authentication*, *Declined*, *Expired*. Never the token or link,
  never the invitee's display name or anything about their account before they are seated.
- **C3. Sending never says whether the address has an account.** The dialog answers every send with the same "Invitation sent to
  <address>" and the email goes out either way; the status starts at *Sent* for everyone. The one exception is an address that is
  already a member of this entity (the owner can see the members list anyway): "Already a member."
  - Stronger (recommended): as above. Weaker: tell the owner "this person already has an account" so the dialog can say "they'll
    see it next time they sign in".
  - Attacker's reach with the weaker option: any owner, including someone who makes a throwaway entity, can test which addresses
    have Polycarpic accounts, one address at a time. **Principal: D1.**
- **C4. Revoke** is available to owners on *Sent* and *Accepted, waiting…* rows, with a confirm step. A revoked invitation's link
  stops working at once; the invitee is not emailed about it.
- **C5. Re-invite** makes a new link and kills the old one; the dialog says the earlier link no longer works. An expired or
  declined row offers Re-invite; a live one offers Resend (same rule: new link, old one dead).
- **C6. Limits, shown as a plain message, never silently dropped:** a cap on live invitations per entity and on emails one owner
  can send per day (numbers set at the ruling). Message: "You've sent as many invitations as you can for now. Try again
  tomorrow." This stops the app being used to send mail to strangers.
- **C7. Refused raise.** When an owner raises a member who has no multi-factor authentication, the message is "<Name> needs to set
  up multi-factor authentication before they can be made <role>." Nothing more about their account.

## 2. The invitation email (binding, from POLY-169; DESIGN 5.16 wording)

- **C8.** Goes only to the invited address. Fixed text; its only variable parts are the inviter's display name and the entity's
  name, in subject and body, as plain text, line breaks and control characters stripped, length-capped, never made into links.
  No other entity detail (no members, amounts, accounts). It says multi-factor authentication will be asked for.
- **C9.** The email carries exactly one link, the invitation link. No decline link, no unsubscribe link with a token, no tracking
  pixel.
- **C10. One email for everyone.** The text must not depend on whether the address has an account (so that a shared or forwarded
  mail tells nobody either). Wording such as "Open this link to accept. If you don't have an account yet, you'll create one."
- **C11. Opening the link changes nothing.** Mail scanners open links on their own. Opening the link only shows a page; accepting,
  declining and claiming are each a button the person presses.

## 3. Arriving by the link with no account

- **C12. The link page** reads the token once, removes it from the address bar, and sends no referrer. The token is never shown,
  never put back into a URL, never kept in local storage. If the person goes to Sign in instead (they have an account after all),
  the token survives only for that sign-in, in memory or a short-lived cookie the page's script cannot read.
- **C13. Names on Sign up before the account exists.** Today Sign up shows no names ("Your invitation is ready").
  - Stronger (recommended): keep it so. The person has just come from the email that names both; Sign up adds nothing to learn.
  - Weaker: a rate-limited endpoint turns the token into the inviter's and entity's names for the held-invitation line.
  - Attacker's reach with the weaker option: whoever finds a leaked link (a forwarded mail, a browser history, a log) reads both
    names and learns the link is live without making an account or leaving a trace in the account tables. It is also a second
    public door that answers for a token. **Principal: D2.**
- **C14. After the account is created** the person meets the accept step (section 5) before multi-factor set-up, then set-up, then
  seating. The waiting page and banner show the entity and inviter names only (approved), and the role (C16).

## 4. Arriving by the link signed in, with multi-factor authentication

- **C15. The accept page shows names only after both checks pass:** the token is live and the signed-in account's address is the
  invited address. Until then it shows nothing about the invitation.
- **C16. Before consent it may show:** the entity's name, the inviter's name, the role, and a fixed sentence of what the role
  allows ("can see balances and activity, cannot change anything" for viewer; manager and owner likewise, from DESIGN 5.7). The
  email already states the role. Never members, amounts, accounts, or other invitees.
  - The approved waiting page shows names only. Adding the role and its fixed sentence there too: attacker's reach is that a
    stolen password before set-up reads the role as well as the names, which the email already carries. Recommended: allow it.
    **Principal: D3.**
- **C17. Accept is a deliberate button press** (token plus explicit consent, SECURITY R-22), sent as a form post that cannot be
  forged from another site. With multi-factor authentication already on, Accept seats them at once and lands on the entity.
- **C18. Wrong account.** The invitation is bound to the address, not to whoever holds the link, and the accept route must keep it
  so.
  - Stronger (recommended, what exists for sign-up): token **and** matching address. Signed in as someone else, the page shows the
    one "This invitation link doesn't work for this account" text (C24) and offers Sign out.
  - Weaker: the token alone, for any signed-in account.
  - Attacker's reach with the weaker option: anyone who is forwarded or finds the link joins the entity under their own account at
    the invited role, owner included. **Principal: D4.**
- **C19. Expired, revoked, declined or already-used link:** one text (C24), no names. Already accepted by this same account: it
  may say "You've already joined" and link to the entity, because this person can already see it.

## 5. Signed in without multi-factor authentication (and new accounts)

- **C20. Consent comes before set-up** (POLY-169 decision B): the same accept page as C15–C16, Accept and Decline. Accept binds
  the invitation to this account (pending) and then opens the set-up dialog; set-up seats them. Leaving set-up keeps the
  invitation pending, shown on the waiting page and banner; the person may still decline from there.
- **C21.** Before set-up the person sees only their own Person and the waiting page; nothing of the entity's books.
- One accept page for new and existing people (recommended: one flow to design, test and explain). **Principal: D5** — whether a
  new account, which already proved the link at sign-up, still presses Accept (recommended: yes, so "accepting" means the same
  thing for everyone, as the Principal asked).

## 6. Decline

- **C22.** Decline is a button on the accept page or the waiting page, so it needs the signed-in invited account and the token or
  an invitation already bound to that account. It is final; the owner sees *Declined* and may re-invite. No confirmation email.
  - Stronger (recommended): no decline without an account; someone who does not want to join ignores the email and it expires.
  - Weaker: a decline button on the link page that works without an account.
  - Attacker's reach with the weaker option: whoever finds a leaked link can turn the invitation down on the invitee's behalf,
    and it is one more public door that acts on a token. The harm is a nuisance (the owner re-invites). **Principal: D6.**

## 7. A higher role for someone already seated

- **C23.** The accept page says "You're a <current role> of <entity>. Accepting makes you <new role>." and what the new role
  allows. With multi-factor authentication, Accept raises at once. Without it, Accept leaves the raise pending until set-up
  (POLY-91 applies it as a raise at set-up). An invitation to the same or a lower role says "You already have this access or
  more; nothing will change." It never lowers a role. The owner's list shows the pending raise as a pending invitation (C2).

## 8. Messages that must not tell cases apart, and rate limits

- **C24. One text** for unknown, malformed, expired, revoked, declined, already-used (by another account) and wrong-account links:
  "This invitation link doesn't work. It may have expired or been withdrawn, or it was sent to a different address. Sign in with
  the account for the address it was sent to, or ask the person who invited you for a new one." No names, no address, no role.
  The page is the same in every case.
- **C25.** The invite dialog's answer is the same for an address with or without an account (C3), and the send takes the same
  time (mail goes from the background worker).
- **C26. Rate limits** on opening an invitation (the token check), Accept, Decline and the owner's send, per network address and
  per account; one message, "Too many attempts. Wait a minute and try again." (DESIGN 5.15), never saying which limit.

## For the Principal

| | Question | Recommended |
|---|---|---|
| D1 | Tell an owner whether an invited address already has an account? | No |
| D2 | Show inviter and entity names on Sign up before the account exists? | No |
| D3 | Show the role and what it allows on the accept and waiting pages before set-up? | Yes |
| D4 | Bind an invitation to the invited address, not to whoever holds the link? | Yes (as today) |
| D5 | A new account also presses Accept before set-up? | Yes |
| D6 | Allow declining without an account? | No |

## Addendum 1 (after the inventory @ 36a0d08b and ux's flow proposal @ 5968d424)

- **A1.1 One invitation page for every address.** The email link opens one page (`/invitation`), never `/sign-up`, so the link is
  the same whether or not the address has an account (C10). `/sign-up` is public and ignores an existing session today; the
  invitation page must branch on the session: signed out → Accept and create account, or Sign in to accept; signed in → Accept as
  this account. A signed-in person is never offered sign-up. After Sign in to accept, the person returns to the page and presses
  Accept (ux's C1 (a)); signing in alone accepts nothing (R-22). C12 holds on this page: token read once, removed from the address
  bar, no referrer, no caching.
- **A1.2 The owner's pending view covers a claimed, unseated invitation.** C2's status *Accepted, waiting for multi-factor
  authentication* is exactly that row; the owner may see it. It needs a new owner-only reader returning the address, role, dates
  and status, and nothing else; the general column grant is not widened. It does not tell the owner whether the address had an
  account, because it appears only after the invitee acts, for new and existing people alike. *Declined* must show as declined,
  not as revoked, even if decline is stored the same way. A one-line notice to the owner on decline or on joining (ux F2) is
  allowed: the address and the entity only.
- **A1.3 D2 changes: I now recommend showing the two names before sign-up, with conditions.** ux's draft makes the case and I
  re-weighed the reach. Plainly: only someone who already has the link can read the names, and that person can today create an
  account with it (R-22) and then read the same names on the waiting page; the link going live or dead is already answered by the
  sign-up check. What the lookup adds is reading the names *without* creating an account, so without spending the link and
  without a trace the owner or the invitee would notice. Conditions if chosen: names and role only (as D3), 80-character cap,
  plain text; rate-limited per network address; never cached; the page acts on nothing until a button is pressed (C11); a dead,
  revoked, used or unknown link gets the one C24 text with no names. Cost: one more public lookup to build and test.
- **A1.4 D4 stands, against ux's "Accept as Pat".** The invitation is bound to the address today; ux's draft would let any signed-in
  account accept with the link. Reach of the weaker option: a forwarded or leaked link joins the entity under the finder's own
  account at the invited role, owner included, and the owner sees a stranger. With A1.3 adopted, a wrong account may see the
  names (it could sign out and see them anyway), but Accept is refused with: "This invitation was sent to a different address.
  Sign out and sign in with the account for that address." This replaces C15's "names only after the address matches" and C24's
  wrong-account case, only if D2 is yes.
- **A1.5 D6 stands (decline needs the signed-in invited account), against ux's F1.** With A1.3 adopted the signed-out page exists,
  so a Decline there costs little to build. Reach of the weaker option: whoever finds the link turns the invitation down for the
  invitee, without an account and without a trace; the owner re-invites. Recommendation stays no: a person who does not want to
  join can ignore the email. Decline asks for no multi-factor authentication (it removes access, never grants it).
- **A1.6 Expiry wording.** ux's dead-link text says 14 days; the only invitation that exists now (the operator's) expires in 7, and
  the entity invitation's length is set at the ruling. The text must not name a number until then, or should use the ruled one.
- **A1.7 ux's A6 (b) "Invite as manager instead"** is acceptable: it is an ordinary invitation, emailed to the member's own address
  with its own link, and it raises only after set-up (C23).

Updated table: D2 → recommended **yes, with A1.3's conditions**. D1, D3, D4, D5, D6 unchanged.

## Addendum 2 (after the Principal's decisions of 2026-11-30, "More access is always an offer the person accepts")

Decided: D1 no, D2 no, D3–D5 yes, D6 no; entity invitations expire after 7 days; a low, operator-set cap on new accounts per
inviting user. A1.3 and A1.4's names branch are unused: C15 and C24 stand, and a wrong account sees no names.

### A raise is an offer

- **A2.1 An offer is an invitation.** It is sent to the member's own account address, carries its own link, needs that link and the
  signed-in member to accept (C15–C18), and expires in 7 days. The owner picks the member and the role; they do not type an
  address. The role list shows only roles above the member's current one; the server refuses an offer to the same or a lower role.
- **A2.2 Accept only with the link.** Every claim needs its token (decision of 2026-11-28). An in-app notice on the member's own
  dashboard may say "You have an offer of a new role on <entity>; open the link in your email", but carries no Accept button.
  - Stronger (recommended): as above. Weaker: Accept in the app with no link, since the member is already signed in and seated.
  - Attacker's reach with the weaker option: someone holding the member's signed-in session raises them to owner without access
    to their mailbox. **Principal: D7** (only if ux wants Accept in the app; otherwise nothing to decide).
- **A2.3 The member's page** (C23, now the normal case): "<Inviter> offered you the <role> role on <entity>. You're a <current
  role> now.", what the new role allows, and for owner the duties as well: "An owner counts for approvals, and the last owner
  can't leave the entity." Accept, Decline. The email may name both (the recipient already sees the entity). With multi-factor
  authentication on, Accept takes effect at once; without it (a member whose methods were reset), set-up opens after Accept.
- **A2.4 Removing or lowering withdraws the offer.** Removing a member, or lowering their role, withdraws every offer to them on
  that entity in the same action, including one they accepted that waits for set-up. The owner is told "Their offer of <role> was
  withdrawn." and the link then gets the C24 text.
  - Stronger (recommended): as above. Weaker: the offer stays until the owner withdraws it.
  - Attacker's reach with the weaker option: a person the owner just removed opens the old link and comes back in, at a higher
    role than before. Not for the Principal unless ux proposes the weaker one: it is what removal means.
- **A2.5 Two or more owners (until POLY-112).** The database refuses every direct invitation and offer while an entity has more
  than one owner, and co-owner approval is not built. The screen shows Invite and Offer role as unavailable with the reason
  ("With two owners, invitations need co-owner approval, which isn't available yet."), never as a control that fails on press.
  Lowering and removing follow the same rule: if the database refuses it for a multi-owner entity, the control is unavailable with
  its reason.
- **A2.6 An owner offer and the move from one owner to two.** When a member accepts an owner offer, the entity has two owners and
  every other outstanding invitation and offer sent by the owner is cancelled (this exists in the database). The send dialog for an
  owner offer says so before Send: "If they accept, you'll share ownership: changes to owners will need both of you, and your other
  pending invitations will be cancelled." Cancelled rows show *Cancelled: the entity now has two owners*, and their links get the
  C24 text.
- **A2.7 Limits.** One live offer per member per entity (a new one replaces the old, which is withdrawn). Offers count toward the
  per-entity cap on live invitations and the per-owner daily send cap (C6), not toward the new-account cap.
- **A2.8 What the owner sees.** On the member's row: the current role, then "Offered <role> · expires <date>" with Withdraw; once
  accepted and waiting for set-up, "Accepted <role>, waiting for multi-factor authentication"; then *Declined*, *Expired* or
  *Cancelled*. Nothing about the member's sign-in methods beyond that one status.

### What this changes in C1–C26

- **C3:** an address that is already a member answers "Already a member. To offer another role, use Offer role on their row."
- **C4:** Revoke reads Withdraw for offers; same rule.
- **C6:** covers offers (A2.7) and gains the new-account cap (A2.9).
- **C7:** removed (there is no direct raise to refuse).
- **C23:** replaced by A2.1–A2.3.
- A1.6: the text may now say "Invitations expire after 7 days."

### The new-account cap

- **A2.9 It needs a design condition, because a refusal at send time would tell the owner the address has no account** (against
  D1).
  - Recommended: check the cap when the invitee creates the account, not when the owner sends. The send answers as C3 always does.
    At the cap, Sign up refuses with one fixed line: "This invitation can't create a new account right now. Ask the person who
    invited you." The owner's row then shows "Couldn't join: the new-account limit is reached", which tells the owner the person
    had no account only after the person tried.
  - Weaker: count every invitation to a non-member address against the cap at send time. It leaks nothing, but a cap of 0 would
    then stop invitations to people who already have accounts, which is not what 0 is meant to do.
  - Attacker's reach with a send-time refusal on accountless addresses only: any owner learns which addresses have accounts, one
    send at a time. **Principal: D8** (recommended: check at account creation).

## Addendum 3 ("Email me the link again", flow v3 @ 2d6df31f)

- **A3.1 Acceptable as ux drew it.** It sends a new link only to the address the offer was sent to, which must be the signed-in
  account's own address, and the old link stops working. Attacker's reach: someone holding a stolen session can make Polycarpic
  email the member and spoil the old link, but cannot read the new one; the extra email also warns the member. Limit: 3 presses per
  offer per day, then "Too many attempts. Wait a minute and try again." (C26), within the mail service's per-address cap.
- **A3.2 Who gets it:** any signed-in person with an unaccepted invitation or offer sent to their own address. A new invitee who is
  signed in and waiting has already accepted, so there is no link to resend; they see the set-up prompt, not this button.

## Addendum 4 (Accept in the app behind Confirm it's you; the Principal's change to D7)

### What the account's address proves today

- An account's address is fixed when it is created: no login role can change `user.email`. It was bound at creation by one of: an
  invitation token for that address (password sign-up: proves only that the person held the link, R-22), a Google or GitHub
  address the provider marks verified, or a magic link (proves the mailbox).
- `email_verified` is **not** a reliable "mailbox proven" flag: it is false after a password sign-up (a test pins this) and true
  after Google or GitHub. How a password account later becomes verified was not traced here (ruling stage).
- What does prove the mailbox: the first multi-factor set-up sends a code to the account's address and enrols nothing without it.
  So every enrolled account has, at least once, shown it reads its own mailbox. An account made from a leaked link by someone else
  cannot enrol, so it can never be seated.

### Conditions

- **A4.1 One rule for Accept, on every path.** Accept takes effect only for an account signed in as the invited address (D4) that
  passes Confirm it's you at that moment: the password or a fresh sign-in, plus the code, a backup code or a passkey; a passkey
  alone is a whole check. A Confirm it's you done in the last 5 minutes counts, as for every step-up action (export, purge,
  provider link).
- **A4.2 The emailed link needs the same check.** Once Accept works in the app, the token adds nothing the session lacks, so the
  link path must ask for Confirm it's you too, or it becomes the weaker door. The link only opens the invitation page.
- **A4.3 No multi-factor yet.** Confirm it's you cannot run. Accept binds the invitation to the account (pending, nothing visible)
  and opens set-up; set-up's emailed code and first method are the check, and seating happens in the set-up transaction (as built
  in POLY-169). Leaving set-up leaves it pending; it is never seated without set-up.
- **A4.4 Google- or GitHub-only accounts** have no password. Confirm it's you asks them for a passkey, or for the code or a backup
  code on a sign-in under 5 minutes old; an older session is sent to sign in again first, then back to Accept. Design shows that
  step ("Sign in again to confirm").
- **A4.5 New accounts are unchanged.** Sign-up still needs the token; the new account is not enrolled, so A4.3 applies.
- **A4.6 Where it shows.** An enrolled or unenrolled signed-in account sees its own unaccepted invitations and offers in the app
  (entity, inviter, role, what it allows, D3), each with Accept and Decline. Nothing before sign-in (D2). Accept, Decline and
  Confirm it's you keep their rate limits (C26; Confirm it's you already has its own).

### What replaces "every claim needs its token" (decision of 2026-11-28)

New wording, for the Principal to accept: **"A new account claims an invitation only with its token. An existing account accepts an
invitation sent to its own address only by passing Confirm it's you, or, without multi-factor authentication, by completing its
first set-up, which emails a code to that address."** The provider and magic-link rules (no account created without the token)
stay. SECURITY R-22 and R-23 are reworded at the ruling.

Attacker's reach, by variant:
- **Link plus session, no check (rejected):** someone with a stolen session and the person's open mailbox accepts, owner role included.
- **In the app, no check (rejected):** a stolen session alone accepts.
- **Either path with Confirm it's you (recommended):** the attacker needs the session and the second factor itself (the phone, the
  passkey's device or a backup code); a session and the mailbox together are no longer enough. Left over: someone who has all
  three already controls the account.
- **Not covered:** a mailbox the person lost after enrolling (an old work address) no longer stops them accepting in the app; this
  is in their favour, since a new link to that address would go to whoever holds it now.

### Changes

- **A2.2 and D7** are replaced by A4.1–A4.6.
- **Addendum 3 ("Email me the link again") loses its purpose**: with Accept in the app it only sends mail. Recommended: drop it,
  one less way to make Polycarpic send email. If kept, A3.1's limit stands.

**For the Principal to accept:** the new wording above (it changes the decision of 2026-11-28); dropping "Email me the link again";
and that a Confirm it's you from the last 5 minutes counts, as it does for every other step-up action (the stricter choice, always
asking again at Accept, costs one prompt more and nothing to build).
