# POLY-129 — the invitation experience, in words

ux-designer. The flow and its definition of accepting were approved by the Principal (`process/DECISIONS.md`, "More access is always an offer the person accepts"). Built on seceng's `design-conditions.md` (C1–C26, addenda 1 and 2) and architect's `inventory.md`. One question remains for the Principal: how a member finds an offer besides the email (**G**). Nothing below has a screen or route today except a new person's sign-up and the waiting page (count only); the table at the end sizes every piece and marks the smallest first part.

## What "accepting" means

A person only ever gains access to an entity by accepting an **offer**. An invitation to a new member and a raise of an existing member are the same thing: the owner offers a role on an entity to one email address. **Accepting is pressing Accept on the invitation page, which shows the entity, who made the offer, the role and what the role allows.** It is always a button pressed while signed in as that address; opening a link never does anything by itself. With multi-factor authentication on, Accept takes effect at once. Without it, set-up opens straight after Accept, and the role takes effect the moment set-up is done. You always decide first, then set up. Lowering a role and removing a member are the owner's direct actions and ask nothing of the member.

The same invitation page serves cases B to E.

## A. The owner

1. **Entities** (sidebar): one card per entity; your own Person is always there.
2. **New entity** → dialog: Name, Type, Tax classification. One line per type: *Person*: one individual's own accounts. *Trust*: assets held in trust, taxed on its own. *Business*: a company or sole proprietorship. *Household*: groups people and businesses and can hold joint accounts. *Holding*: groups entities for a holding structure. **Create** → the card appears and the entity joins the top bar's entity switcher; you are its owner and founder. Any signed-in person with multi-factor authentication may create one. (Without it: the existing "Set up multi-factor authentication first" page, then back here.)
3. **Members** on each card: name and role for everyone seated. Owners and managers see every member; a viewer sees only their own row (inventory Q7, for the ruling). Owners also see open offers (managers and viewers see none, C1):
   - a new person's row: address, role, date sent, status *Sent · expires Dec 7*, *Accepted, waiting for multi-factor authentication*, *Declined* or *Expired* (C2);
   - a seated member's row carries a second line under their role: *Manager offered · expires Dec 7*, *Manager accepted, waiting for multi-factor authentication*, *Manager declined*, or *Manager offer expired*.
4. **Invite member** → dialog: Email, then Role as three radio cards, one line each:
   - *Viewer*: sees balances, activity and reports; cannot change anything.
   - *Manager*: records and edits transactions and accounts; cannot change who has access.
   - *Owner*: everything a manager does, plus inviting and removing members and closing the entity.
   Below: "They'll see who invited them and to what, and choose whether to accept. Before they can open it, they set up multi-factor authentication." **Send invite** → "Invitation sent to jo@example.com", the same whether or not that address has an account (C3, D1). An existing member's address answers "Already a member. To give them more access, change their role in the members list." Too many sends: "You've sent as many invitations as you can for now. Try again tomorrow." (C6). On an entity with more than one owner, inviting and offering a higher role wait for co-owner approval (flow 5.12, built separately); until then both are unavailable there, with "Needs every owner's approval, which isn't available yet."
5. **Change role** on a member row, a menu of the three roles:
   - **Lower** (owner → manager → viewer) applies at once, with a confirm that says what they lose.
   - **Higher** opens "Offer Alex Rivera the manager role?" with the manager line and "They'll be asked to accept. Until they do, they stay a viewer. The offer expires in 7 days." → **Send offer**. The row shows *Manager offered*. Alex gets the offer email and finds it in the app (G).
   - **Remove** applies at once, with a confirm.
6. **Withdraw** an open offer (new person or member) → "Withdraw the offer to jo@example.com? Its link stops working at once." → gone; nobody is emailed (C4). **Resend** on a live offer and **Re-invite** / **Offer again** on an expired or declined one send a new link; the earlier one stops working (C5).

## B. A new person, from the email link

1. Email: subject "Sam Mosko invited you to The Moskos on Polycarpic"; body names the role, says multi-factor authentication will be asked for, "Open this link to accept. If you don't have an account yet, you'll create one. The link works for 7 days." One link, nothing else (C8–C10).
2. The link opens the **invitation page**. Signed out it names nothing (D2): "You've been invited to Polycarpic", over two side-by-side cards, a choice, not steps: **I'm new: create an account** · **I have an account: sign in**. The invitation is kept for whichever the person picks (C12).
3. **Create an account** → Sign up with the invitation held ("Your invitation is ready"), then the one choice: Google, GitHub, or email and password.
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

1. The owner sends the offer (A5). The member gets the same email, worded as a role change: subject "Sam Mosko offered you the manager role on The Moskos"; body "Sam Mosko offered you the manager role on The Moskos, where you're a viewer now. Open this link to accept. The link works for 7 days." It also appears in the app (G).
2. Invitation page: "Sam Mosko offered you the **manager** role on **The Moskos**. You're a viewer now." with the manager line. **Accept** · Decline.
3. Accept → with multi-factor authentication: "You're now a manager of The Moskos." Without: "You stay a viewer until you set up multi-factor authentication; then you become a manager." Set-up opens; done → manager. Left early: the waiting page and banner say "You accepted the manager role on The Moskos. Set up multi-factor authentication to start."
4. Decline → "You declined. You're still a viewer of The Moskos." The owner's row shows *Manager declined*.
5. Overlap the database already handles (two offers to one entity, or seated between an offer being sent and accepted): accepting the higher one gives the higher role and never lowers one; a same-or-lower one reads "You already have this access or more; nothing changed."

## F. Saying no, and links that don't work

1. **Decline** is on the invitation page and the waiting page, signed in as the invited address → confirm "Decline Sam Mosko's invitation to The Moskos?" (or "… the manager role on The Moskos?") → "You declined." Final; no email; no multi-factor authentication asked (C22).
2. The owner's row turns *Declined · Nov 30* (or *Manager declined*), with Re-invite / Offer again, and the owner gets one notice: "jo@example.com declined your invitation to The Moskos." (A1.2).
3. No account and not interested: ignore the email; the row turns *Expired* after 7 days (D6).
4. **Expired, withdrawn, declined, used by another account, wrong account, or garbled**: one page, one text, naming nothing: "This invitation link doesn't work. It may have expired or been withdrawn, or it was sent to a different address. Sign in with the account for the address it was sent to, or ask the person who invited you for a new one." (C24). Already accepted by this account: "You've already joined The Moskos" and a link to it (C19).
5. Too many attempts: "Too many attempts. Wait a minute and try again." (C26).

## G. How a member finds an offer besides the email (for the Principal)

A seated member is already signed in to the app most days; an offer only in their inbox is easy to miss. Proposal, all three together:
1. **Notice** in Notifications (the avatar popover, where approval requests already arrive): "Sam Mosko offered you the manager role on The Moskos. Expires Dec 7." with **View offer**, which opens the invitation page (E2).
2. **Banner** on The Moskos' dashboard while the offer is open: "Sam Mosko offered you the manager role here. View offer." Only on the entity the offer is for, and only to that member.
3. **Members list**: the member's own row reads "Manager offered to you" with View offer.
Each one opens the offer from the app with no email link, so it needs the signed-in member to reach their own offer without its token. The current rule is that every claim needs its token. **Depends on seceng's Addendum 2.** If it is ruled out, the notice and banner say "Sam Mosko offered you the manager role on The Moskos. Open the link in the email we sent to rich@… to accept." and have no button. *Recommendation:* in-app View offer. The member is seated, signed in as the address the offer was sent to, and sees only an offer made to them on an entity they already belong to. The same notice could later serve an existing user's first invitation (cases C and D); this proposal limits it to seated members.

## Screens and states, sized

S = a state on an existing screen or a line of text; M = a new dialog or several states; L = a new page with many states. **Part 1** is the smallest whole that lets an owner create an entity and see its members, with no offer of any kind; everything else is Part 2.

| Screen / state | Change | Size | Part |
|---|---|---|---|
| Entities: entity cards (each entity, type, your role) and the only-your-Person state | changed `entities.html` | M | **1** |
| Entities: New entity dialog, one line per type; validation errors | changed `entities.html` | M | **1** |
| Entities: no multi-factor authentication yet → existing "Set up first" page, then back | existing, re-pointed | S | **1** |
| Entities: members list, seated members with roles (owner/manager view; a viewer's own row) | changed `entities.html` | M | **1** |
| Entities: Change role menu: lower and remove, each with confirm | changed `entities.html` | S | **1** |
| Top bar: entity switcher lists every entity; a new one appears there | changed shell | S | **1** |
| Entities: Invite member dialog (role cards, sentence, "Invitation sent", "Already a member", limit reached, multi-owner unavailable) | changed `entities.html` | M | 2 |
| Entities: Offer a higher role confirm; open-offer lines on member rows | changed `entities.html` | M | 2 |
| Entities: pending rows and statuses; Withdraw confirm; Resend / Re-invite / Offer again | changed `entities.html` | M | 2 |
| Owner notices: joined, declined | changed notifications reference | S | 2 |
| Member: offer notice, dashboard banner, own-row line (G) | changed `entities.html`, `dashboard.html`, notifications | M | 2 |
| Emails: invitation and role offer (subject, body per role, one link) | flow 5.16 text | S | 2 |
| Invitation page, signed out: "You've been invited to Polycarpic" and the two cards | **new** `invitation.html` | S | 2 |
| Invitation page, signed in: invitation with and without multi-factor authentication; role offer with and without; declined; already joined; overlap lines | **new** `invitation.html` | L | 2 |
| Invitation page: link doesn't work (also wrong account, with Sign out); too many attempts | **new** `invitation.html` | S | 2 |
| Sign up and Sign in: invitation held, return to the invitation page | changed `sign-up.html`, `login.html` | S | 2 |
| Waiting page and dashboard banner: names, role, "You accepted…", Decline; the role-offer wording | changed `passkey-offer.html`, `dashboard.html` | S | 2 |
| Joined / now a manager lines on the entity's dashboard | changed `dashboard.html` | S | 2 |
| DESIGN flows 5.1, 5.7, 5.11, 5.12, 5.15, 5.16 and spec rows | text | M | 1 and 2 |

Part 1 is about a third of the drawing. It needs the entity and member readers, the create route and lower/remove, but no offer, email or new security path.

**Set at the ruling, not here:** the send limits and new-account cap behind C6 (an instance setting); whether viewers see the full members list (inventory Q7). Letting the inviter choose the expiry is later.
