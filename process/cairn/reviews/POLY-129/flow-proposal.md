# POLY-129 — the invitation experience, in words

ux-designer. The flow and its definition of accepting were approved by the Principal (`process/DECISIONS.md`, "More access is always an offer the person accepts"). Built on seceng's `design-conditions.md` (C1–C26, addenda 1 and 2) and architect's `inventory.md`. Two choices remain for the Principal, each with seceng's recommendation and mine: **D7**, accepting an offer in the app without the emailed link, and **D8**, when the new-account cap is checked (section **G**). Nothing below has a screen or route today except a new person's sign-up and the waiting page (count only); the table at the end sizes every piece and marks the smallest first part.

## What "accepting" means

A person only ever gains access to an entity by accepting an **offer**. An invitation to a new member and a raise of an existing member are the same thing: the owner offers a role on an entity to one email address. **Accepting is pressing Accept on the invitation page, which shows the entity, who made the offer, the role and what the role allows.** It is always a button pressed while signed in as that address; opening a link never does anything by itself. With multi-factor authentication on, Accept takes effect at once. Without it, set-up opens straight after Accept, and the role takes effect the moment set-up is done. You always decide first, then set up. Lowering a role and removing a member are the owner's direct actions and ask nothing of the member.

The same invitation page serves cases B to E.

## A. The owner

1. **Entities** (sidebar): one card per entity; your own Person is always there.
2. **New entity** → dialog: Name, Type, Tax classification. One line per type: *Person*: one individual's own accounts. *Trust*: assets held in trust, taxed on its own. *Business*: a company or sole proprietorship. *Household*: groups people and businesses and can hold joint accounts. *Holding*: groups entities for a holding structure. **Create** → the card appears and the entity joins the top bar's entity switcher; you are its owner and founder. Any signed-in person with multi-factor authentication may create one. (Without it: the existing "Set up multi-factor authentication first" page, then back here.)
3. **Members** on each card: name and role for everyone seated. Owners and managers see every member; a viewer sees only their own row (inventory Q7, for the ruling). Owners also see open offers (managers and viewers see none, C1):
   - a new person's row: address, role, date sent, status *Sent · expires Dec 7*, *Accepted, waiting for multi-factor authentication*, *Declined* or *Expired* (C2);
   - a seated member's row carries a second line under their role: *Offered manager · expires Dec 7* with Withdraw, *Accepted manager, waiting for multi-factor authentication*, then *Declined*, *Expired* or *Cancelled* (A2.8). Nothing else about the member's sign-in methods.
   - *Couldn't join: the new-account limit is reached* on a new person's row, if the inviter's new-account cap stopped them at sign-up (D8).
4. **Invite member** → dialog: Email, then Role as three radio cards, one line each:
   - *Viewer*: sees balances, activity and reports; cannot change anything.
   - *Manager*: records and edits transactions and accounts; cannot change who has access.
   - *Owner*: everything a manager does, plus inviting and removing members and closing the entity.
   Below: "They'll see who invited them and to what, and choose whether to accept. Before they can open it, they set up multi-factor authentication." **Send invite** → "Invitation sent to jo@example.com", the same whether or not that address has an account (C3, D1). An existing member's address answers "Already a member. To offer another role, use Offer role on their row." (C3). Too many sends: "You've sent as many invitations as you can for now. Try again tomorrow." (C6; offers count too).
5. **On a member's row**, three actions:
   - **Offer role** (owners only; only roles above the member's current one are listed; a viewer gets Manager and Owner, a manager gets Owner, an owner gets none) → "Offer Alex Rivera the manager role?" with the manager line and "They'll be asked to accept, from the link we email them. Until then they stay a viewer. The offer expires after 7 days." → **Send offer**. The owner picks the member and the role, never types an address (A2.1). One live offer per member: a new one replaces the old, which is withdrawn (A2.7).
     For **Owner** the dialog adds, before Send: "If they accept, you'll share ownership: changes to owners will need both of you, and your other pending invitations will be cancelled." (A2.6).
   - **Lower role** applies at once, with a confirm that says what they lose.
   - **Remove** applies at once, with a confirm.
   Lowering or removing a member also withdraws any offer to them on this entity, accepted-and-waiting included; the confirm says so and afterwards "Their offer of manager was withdrawn." (A2.4).
6. **Withdraw** an open invitation or offer → "Withdraw the invitation to jo@example.com? Its link stops working at once." (or "the offer of manager to Alex Rivera") → gone; nobody is emailed (C4). **Resend** on a live one and **Re-invite** / **Offer again** on an expired or declined one send a new link; the earlier one stops working (C5).
7. **Two or more owners** (until co-owner approval, POLY-112): Invite member and Offer role show as unavailable, never as a control that fails on press, with "With two owners, invitations need co-owner approval, which isn't available yet." Lower role and Remove follow the same rule wherever the database refuses them on a multi-owner entity (A2.5). When an owner offer is accepted and the entity goes from one owner to two, every other open invitation and offer the owner sent turns *Cancelled: the entity now has two owners* (A2.6).

## B. A new person, from the email link

1. Email: subject "Sam Mosko invited you to The Moskos on Polycarpic"; body names the role, says multi-factor authentication will be asked for, "Open this link to accept. If you don't have an account yet, you'll create one. The link works for 7 days." One link, nothing else (C8–C10).
2. The link opens the **invitation page**. Signed out it names nothing (D2): "You've been invited to Polycarpic", over two side-by-side cards, a choice, not steps: **I'm new: create an account** · **I have an account: sign in**. The invitation is kept for whichever the person picks (C12).
3. **Create an account** → Sign up with the invitation held ("Your invitation is ready"), then the one choice: Google, GitHub, or email and password.
   If the inviter has reached the cap on new accounts their invitations may create (D8), creating the account is refused, nothing is created, and Sign up shows one caution note: "This invitation can't create a new account right now. Ask the person who invited you." The invitation stays live until it expires, so the same link works if the operator raises the cap meanwhile. The owner's row shows *Couldn't join: the new-account limit is reached*, and the owner gets one notice with the same words.
4. Account created → back on the **invitation page**, now signed in as the invited address: "Sam Mosko invited you to **The Moskos** as a **viewer**. Viewers see balances, activity and reports and cannot change anything." "Joining asks you to set up multi-factor authentication next." **Accept** · Decline (D5).
5. Accept → the set-up dialog opens over the page (password, emailed code, passkey or app).
6. Done → **in**: The Moskos' dashboard, "You've joined The Moskos as a viewer."
   Left before accepting: the invitation page returns at the next sign-in until the offer expires. Left after accepting, before set-up finished: each sign-in shows the waiting page, "You accepted Sam Mosko's invitation to The Moskos (viewer). Set up multi-factor authentication to open it." with Set up and Decline; their own dashboard carries the same banner (C20, D3). An accepted offer waiting for set-up does not expire.

## C. An existing user who has multi-factor authentication

1. Email link →
   - **Signed in as the invited address**: the invitation page (names, role, what it allows). **Accept** · Decline. Accept → **in** at once: The Moskos' dashboard (C17).
   - **Signed out**: the two cards (B2); **I have an account: sign in** → back on the invitation page → **Accept** → in. Signing in alone accepts nothing.
   - **Signed in as another account**: no names, no Accept; the text every unusable link gets (F4), with **Sign out**, which leads to Sign in with the invitation kept (D4).

## D. An existing user with no multi-factor authentication (own Person only)

1. Email link → invitation page (sign in first if signed out, as C).
2. **Accept** → the set-up dialog opens straight away.
3. Done → **in**. Left early → the waiting page and banner, as in B6.

## E. A seated member offered a higher role

1. The owner sends the offer (A5). The member gets the same email, worded as a role change: subject "Sam Mosko offered you the manager role on The Moskos"; body "Sam Mosko offered you the manager role on The Moskos, where you're a viewer now. Open this link to accept. The link works for 7 days." The member also sees a notice in the app pointing to that email (D7).
2. Email link → invitation page, signed in as the member (sign in first if needed, as C): "Sam Mosko offered you the **manager** role on **The Moskos**. You're a viewer now." with the manager line. For an owner offer, also: "An owner counts for approvals, and the last owner can't leave the entity." (A2.3). **Accept** · Decline.
3. Accept → with multi-factor authentication: "You're now a manager of The Moskos." Without (a seated member whose methods an operator reset): "You stay a viewer until you set up multi-factor authentication; then you become a manager." Set-up opens; done → manager. Left early: the waiting page and banner say "You accepted the manager role on The Moskos. Set up multi-factor authentication to start."
4. Decline → "You declined. You're still a viewer of The Moskos." The owner's row shows *Declined*.
5. An owner offer accepted: the entity now has two owners; the member lands on it as owner, and the sender's other open invitations and offers are cancelled (A2.6).
6. Overlap the database already handles (someone seated between an invitation being sent and accepted): accepting a higher one gives the higher role and never lowers one; a same-or-lower one reads "You already have this access or more; nothing changed."

## F. Saying no, and links that don't work

1. **Decline** is on the invitation page and the waiting page, signed in as the invited address → confirm "Decline Sam Mosko's invitation to The Moskos?" (or "… the manager role on The Moskos?") → "You declined." Final; no email; no multi-factor authentication asked (C22).
2. The owner's row turns *Declined · Nov 30*, with Re-invite / Offer again, and the owner gets one notice: "jo@example.com declined your invitation to The Moskos." (A1.2).
3. No account and not interested: ignore the email; the row turns *Expired* after 7 days (D6).
4. **Expired, withdrawn, cancelled, declined, used by another account, wrong account, or garbled**: one page, one text, naming nothing: "This invitation link doesn't work. It may have expired or been withdrawn, or it was sent to a different address. Sign in with the account for the address it was sent to, or ask the person who invited you for a new one." (C24). Already accepted by this account: "You've already joined The Moskos" and a link to it (C19).
5. Too many attempts: "Too many attempts. Wait a minute and try again." (C26).

## G. Choices for the Principal

| | Question | seceng | ux |
|---|---|---|---|
| D7 | May a seated member accept an offer in the app, without the emailed link? | No | No |
| D8 | Check the new-account cap when the invitee creates the account, not when the owner sends? | Yes | Yes |

**D7, accepting in the app.**
- *Weaker (in-app Accept):* the member is already signed in and seated, so a notice or banner could carry Accept directly. seceng's attacker's reach: "someone holding the member's signed-in session raises them to owner without access to their mailbox."
- *Stronger (link only, recommended by both):* every acceptance needs the emailed link, as the Principal ruled on 2026-11-28. The mailbox is the second thing an attacker would need.
- *ux:* I agree with seceng. A role offer is rare, the email arrives within a minute, and an owner offer carries duties worth a moment's pause. What the member sees in the app instead, so the offer is not missed:
  1. A **notice** in Notifications (the avatar popover, where approval requests already arrive): "Sam Mosko offered you the manager role on The Moskos. Open the link in the email we sent you to accept or decline. Expires Dec 7."
  2. A **banner** on The Moskos' dashboard while the offer is open, to that member only: "You have an offer of the manager role here. Open the link in your email to accept or decline."
  3. Their own row in the members list: "Offered manager · see your email".
  None has an Accept or Decline button. Each could carry **Email me the link again**, which sends a new link to the member's own address and stops the old one working; someone holding the session gains nothing they can open. *Not yet ruled by seceng*; without it the member asks the owner to resend.

**D8, the new-account cap.**
- *Recommended by both: check at account creation.* The owner's send answers the same for every address (D1 holds). An invited new person at the cap sees, on Sign up, "This invitation can't create a new account right now. Ask the person who invited you." Nothing is created and the link stays live until it expires (B3). The owner's row shows *Couldn't join: the new-account limit is reached*, with a notice in the same words. That tells the owner the address had no account, but only after the person tried, which the owner would learn anyway once they joined.
- *Weaker: count every invitation to a non-member address at send.* Leaks nothing, but a cap of 0 would also stop invitations to people who already have accounts, which is not what 0 means.
- *ux:* agree with checking at account creation. Its cost is one dead end for the invited person. The text keeps it short and points them to the one person who can help.

## Screens and states, sized

S = a state on an existing screen or a line of text; M = a new dialog or several states; L = a new page with many states. **Part 1** is the smallest whole that lets an owner create an entity and see its members, with no offer of any kind; everything else is Part 2.

| Screen / state | Change | Size | Part |
|---|---|---|---|
| Entities: entity cards (each entity, type, your role) and the only-your-Person state | changed `entities.html` | M | **1** |
| Entities: New entity dialog, one line per type; validation errors | changed `entities.html` | M | **1** |
| Entities: no multi-factor authentication yet → existing "Set up first" page, then back | existing, re-pointed | S | **1** |
| Entities: members list, seated members with roles (owner/manager view; a viewer's own row) | changed `entities.html` | M | **1** |
| Entities: Lower role and Remove, each with confirm; unavailable with reason where the database refuses them | changed `entities.html` | S | **1** |
| Top bar: entity switcher lists every entity; a new one appears there | changed shell | S | **1** |
| Entities: Invite member dialog (role cards, sentence, "Invitation sent", "Already a member", limit reached) | changed `entities.html` | M | 2 |
| Entities: Offer role dialog (higher roles only; the owner offer's two-owner warning); open-offer lines on member rows; offer withdrawn by lower/remove | changed `entities.html` | M | 2 |
| Entities: pending rows and statuses (incl. Cancelled, Couldn't join); Withdraw confirm; Resend / Re-invite / Offer again | changed `entities.html` | M | 2 |
| Entities: two or more owners, Invite and Offer role unavailable with the reason | changed `entities.html` | S | 2 |
| Owner notices: joined, declined, couldn't join | changed notifications reference | S | 2 |
| Member: offer notice, dashboard banner, own-row line, each pointing to the email (D7) | changed `entities.html`, `dashboard.html`, notifications | M | 2 |
| Emails: invitation and role offer (subject, body per role, one link) | flow 5.16 text | S | 2 |
| Invitation page, signed out: "You've been invited to Polycarpic" and the two cards | **new** `invitation.html` | S | 2 |
| Invitation page, signed in: invitation with and without multi-factor authentication; role offer with and without; declined; already joined; overlap lines | **new** `invitation.html` | L | 2 |
| Invitation page: link doesn't work (also wrong account, with Sign out); too many attempts | **new** `invitation.html` | S | 2 |
| Sign up and Sign in: invitation held, return to the invitation page; Sign up's new-account cap note (D8) | changed `sign-up.html`, `login.html` | S | 2 |
| Waiting page and dashboard banner: names, role, "You accepted…", Decline; the role-offer wording | changed `passkey-offer.html`, `dashboard.html` | S | 2 |
| Joined / now a manager lines on the entity's dashboard | changed `dashboard.html` | S | 2 |
| DESIGN flows 5.1, 5.7, 5.11, 5.12, 5.15, 5.16 and spec rows | text | M | 1 and 2 |

Part 1 is about a third of the drawing. It needs the entity and member readers, the create route and lower/remove, but no offer, email or new security path.

**Set at the ruling, not here:** the send limits and new-account cap behind C6 (an instance setting); whether viewers see the full members list (inventory Q7). Letting the inviter choose the expiry is later.
