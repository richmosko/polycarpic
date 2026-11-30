# POLY-129 — the invitation experience, in words

ux-designer, for the Principal's review before anything is drawn. Built on seceng's `design-conditions.md` (C1–C26, decisions D1–D6, addendum 1) and architect's `inventory.md`. The Principal's choices are in **Choices**, with seceng's recommendation beside mine; after the addendum the two agree on every one. On A6 the team-lead's position against it is shown too. Nothing below has a screen or route today except a new person's sign-up and the waiting page (count only); the table at the end sizes every piece and marks the smallest first part.

## What "accepting an invitation" means

An invitation is an offer from an entity's owner, sent to one email address: "join *this entity* as *this role*." **Accepting is pressing Accept on the invitation page, which names the entity, the person who invited you, the role and what the role allows.** It is always a button you press while signed in as the invited address; opening the link never does anything by itself. Accepting is not yet getting in: you are **in** (the entity appears in your switcher and you land on its dashboard) once you have accepted *and* multi-factor authentication is on. If it is already on, Accept gets you in at once. If not, set-up opens straight after you accept, and you are in the moment it is done. You always decide first, then set up.

The same invitation page serves cases B to E.

## A. The owner

1. **Entities** (sidebar): one card per entity; your own Person is always there.
2. **New entity** → dialog: Name, Type, Tax classification. One line per type: *Person*: one individual's own accounts. *Trust*: assets held in trust, taxed on its own. *Business*: a company or sole proprietorship. *Household*: groups people and businesses and can hold joint accounts. *Holding*: groups entities for a holding structure. **Create** → the card appears and the entity joins the top bar's entity switcher; you are its owner and founder. Any signed-in person with multi-factor authentication may create one, whatever their roles elsewhere. (No multi-factor authentication yet: the existing "Set up multi-factor authentication first" page opens instead, then returns here.)
3. **Members** on each card: name and role for everyone seated. Owners and managers see every member; a viewer sees only their own row today (the product manager decides whether viewers see the rest, inventory Q7). Owners also see pending invitations as rows (managers and viewers see none, C1): address, role, date sent, and a status: *Sent · expires Dec 7*, *Accepted, waiting for multi-factor authentication*, *Declined*, *Expired* (C2). Telling *Sent* from *Accepted, waiting…* needs a new owner-only reader; possible, not yet built.
4. **Invite member** → dialog: Email, then Role as three radio cards, one line each:
   - *Viewer*: sees balances, activity and reports; cannot change anything.
   - *Manager*: records and edits transactions and accounts; cannot change who has access.
   - *Owner*: everything a manager does, plus inviting and removing members and closing the entity.
   Below: "They'll see who invited them and to what, and choose whether to accept. Before they can open it, they set up multi-factor authentication." **Send invite**. On an entity with more than one owner, inviting waits for co-owner approval (flow 5.12), which is built separately; until then the button there is unavailable and says "Invitations on an entity with more than one owner need every owner's approval, which isn't available yet." Every send answers "Invitation sent to jo@example.com", whether or not that address has an account (C3); an existing member's address answers "Already a member." Too many sends: "You've sent as many invitations as you can for now. Try again tomorrow." (C6).
5. **Revoke** (on *Sent* and *Accepted, waiting…* rows) → "Revoke the invitation to jo@example.com? Its link stops working at once." → the row goes. The invitee is not emailed (C4). **Resend** on a live row and **Re-invite** on an expired or declined one send a new link; the dialog says the earlier link no longer works (C5).
6. **Raise refused.** Changing a member to manager or owner when they have no multi-factor authentication shows: "Alex Rivera needs to set up multi-factor authentication before they can be made a manager. Their role hasn't changed." (C7). The owner raises again once they have set it up. (Choice A6 would add a button here.)

## B. A new person, from the email link

1. Email: subject "Sam Mosko invited you to The Moskos on Polycarpic"; body names the role, says multi-factor authentication will be asked for, "Open this link to accept. If you don't have an account yet, you'll create one." One link, nothing else (C8–C10).
2. The link opens the **invitation page** (one link for everyone, so the email says nothing about whether an account exists). Signed out, it shows the choice as two side-by-side cards, not steps: **I'm new: create an account** · **I have an account: sign in**, under "You've been invited to Polycarpic" (choice D2 decides whether it reads "Sam Mosko invited you to The Moskos" instead). The invitation is kept for whichever the person picks (C12).
3. **Create an account** → Sign up with the invitation held ("Your invitation is ready"), then the one choice: Google, GitHub, or email and password.
4. Account created → back on the **invitation page**, now signed in: "Sam Mosko invited you to **The Moskos** as a **viewer**. Viewers see balances, activity and reports and cannot change anything." "Joining asks you to set up multi-factor authentication next." **Accept** · Decline. **Accepted here** (D5).
5. Accept → the set-up dialog opens over the page (password, emailed code, passkey or app).
6. Done → **in**: The Moskos' dashboard, "You've joined The Moskos as a viewer."
   Left before accepting: the invitation stays open until it expires; signing in again shows the invitation page. Left after accepting, before set-up finished: each sign-in shows the waiting page, "You accepted Sam Mosko's invitation to The Moskos (viewer). Set up multi-factor authentication to open it." with Set up and Decline, and their own dashboard carries the same banner (C20).

## C. An existing user who has multi-factor authentication

1. Email link →
   - **Signed in as the invited address**: the invitation page (names, role, what it allows). **Accept** · Decline. Accept → **in** at once: The Moskos' dashboard (C17).
   - **Signed out**: the two cards, as in B2; **I have an account: sign in** (password and code, or passkey) → back on the invitation page → **Accept** → in.
   - **Signed in as another account**: no Accept (D4: the invitation belongs to the address it was sent to). If D2 is yes, the page shows the names and "This invitation was sent to a different address. Sign out and sign in with the account for that address." with **Sign out**, which leads to Sign in with the invitation kept (seceng A1.4). If D2 is no, the page names nothing and shows the text every unusable link gets (F4), with the same Sign out.

## D. An existing user with no multi-factor authentication (own Person only)

1. Email link → invitation page (sign in first if signed out, as C).
2. **Accept** → accepted; the set-up dialog opens straight away.
3. Done → **in**. Left early → the waiting page and banner as in B6.

## E. Someone already seated who should have a higher role

1. A seated member's role changes by the owner's raise, not by an invitation: the invite dialog answers "Already a member" to a member's address (C3).
2. **Owner raises** the member in the members list. With multi-factor authentication on, the new role applies at once. Without it, the raise is refused with the message in A6 above; the member keeps their role, and the owner raises again once they have set it up.
3. The rare overlap the database already handles: someone holding two invitations to the same entity, or seated between an invitation being sent and accepted. Accepting the higher one gives the higher role and never lowers one. It has no screen of its own, only the invitation page's result line: "You're now a manager of The Moskos." or "You already have this access or more; nothing changed."

## F. Saying no, and links that don't work

1. **Decline** is on the invitation page and the waiting page, signed in as the invited address → confirm "Decline Sam Mosko's invitation to The Moskos?" → "You declined. Nothing was shared with you." Final; no email (C22).
2. The owner's row turns *Declined · Nov 30*, with Re-invite.
3. Not wanting to join and having no account: ignore the email; the row turns *Expired* after it expires (choice D6). How long an entity invitation lasts is set at the ruling; no screen or email names a number of days until then (seceng A1.6). Once accepted, an invitation waiting for set-up does not expire.
4. **Expired, revoked, declined, used by another account, wrong account, or garbled**: one page, one text, naming nothing: "This invitation link doesn't work. It may have expired or been withdrawn, or it was sent to a different address. Sign in with the account for the address it was sent to, or ask the person who invited you for a new one." (C24). Already accepted by this same account: "You've already joined The Moskos" and a link to it (C19).
5. Too many attempts anywhere here: "Too many attempts. Wait a minute and try again." (C26).

## Choices for the Principal

| | Question | seceng | ux |
|---|---|---|---|
| D2 | Name the inviter and entity on the signed-out invitation page and Sign up, before anyone signs in? | Yes, with conditions (addendum A1.3; architect's inventory Q9 said no before it) | Yes |
| D1 | Tell an owner whether an invited address already has an account? | No | No |
| D3 | Show the role and what it allows before set-up (invitation and waiting pages)? | Yes | Yes |
| D4 | Bind an invitation to the invited address, not to whoever holds the link? | Yes | Yes |
| D5 | A new account also presses Accept before set-up? | Yes | Yes |
| D6 | Allow declining without an account? | No | No |
| A6 | A refused raise also offers **Invite as manager instead**? | Acceptable (A1.7); team-lead: No | Yes |

**D2, names before signing in.** seceng and ux now both recommend yes; the architect's inventory (Q9) recommended no before seceng re-weighed it.
- *Attacker's reach, in seceng's words (A1.3):* "only someone who already has the link can read the names, and that person can today create an account with it and then read the same names on the waiting page… What the lookup adds is reading the names *without* creating an account, so without spending the link and without a trace the owner or the invitee would notice." Conditions: names and role only, 80-character cap, plain text, rate-limited per network address, never cached, nothing happens until a button is pressed, and a dead link gets the one text with no names.
- *If no:* the person creates an account on a page that does not say who invited them or to what, having just read both in the email. Nothing extra to build.
- *ux, why yes:* the Principal's confusion was exactly a page asking for work before saying what it is for. For a new person the signed-out invitation page and Sign up are that page: they leave the email, land on a form, and must trust that it is the same invitation. With the names, the page reads "Sam Mosko invited you to The Moskos", and the person creates the account knowing why. Cost: one rate-limited public lookup (new; today only a yes/no check exists) and the reach above. Both designs keep Accept on the invitation page after sign-up (D5), so accepting means the same thing either way.

**D6:** I agree with seceng. Declining without an account would let whoever finds the link turn it down for the invitee, without a trace; ignoring the email is a plain "no" and expires on its own. Decline never asks for multi-factor authentication.

**A6, "Invite as manager instead" on a refused raise.** Not in the flow above; shown here as an option.
- *What it does:* the refused-raise message gets a button that emails the member an invitation to the higher role. They accept it on the invitation page, and the role applies when they set up multi-factor authentication. It is a raise that waits, by invitation.
- *ux, yes:* without it the owner has to remember to come back, and the member never hears they were asked for. The member accepts the higher role themselves, which an ordinary raise does not ask of them. seceng finds it acceptable (A1.7): an ordinary invitation to the member's own address, raising only after set-up.
- *team-lead, no:* the Principal decided today that a raise for a member without multi-factor authentication is refused and made again later. An invitation to a higher role for that member would be a held raise by another door. A seated member's role changes by the owner's raise.
- *If yes, C3 bends:* the invite dialog still answers "Already a member" to a member's address, but this button bypasses the dialog for exactly one case: the member named in the refused raise, at the role that was refused. A member's address typed into the dialog stays refused.

## Screens and states, sized

Size is the drawing effort: S = a state on an existing screen or a line of text; M = a new dialog or several states; L = a new page with many states. **Part 1** marks the smallest whole that lets an owner create an entity and see its members, with no invitation at all; everything else is Part 2. The Principal may split the work there.

| Screen / state | Change | Size | Part |
|---|---|---|---|
| Entities: entity cards (each entity, type, your role) and the only-your-Person state | changed `entities.html` | M | **1** |
| Entities: New entity dialog, one line per type; validation errors | changed `entities.html` | M | **1** |
| Entities: no multi-factor authentication yet → existing "Set up first" page, then back | existing, re-pointed | S | **1** |
| Entities: members list, seated members with roles (owner/manager view; a viewer's own row) | changed `entities.html` | M | **1** |
| Top bar: entity switcher lists every entity; a new one appears there | changed shell, shared by all screens | S | **1** |
| Entities: Invite member dialog (role cards, sentence, "Invitation sent", "Already a member", limit reached, multi-owner unavailable) | changed `entities.html` | M | 2 |
| Entities: pending rows and statuses; Revoke confirm; Resend / Re-invite | changed `entities.html` | M | 2 |
| Entities: refused-raise message (+ "Invite as manager instead" if A6) | changed `entities.html` | S | 2 |
| Owner notices: joined, declined | changed notifications reference | S | 2 |
| Invitation email (subject, body per role, one link) | flow 5.16 text | S | 2 |
| Invitation page, signed out: the two cards (with and without names, per D2) | **new** `invitation.html` | M | 2 |
| Invitation page, signed in: with multi-factor authentication; without; declined; already joined; the overlap result lines (E3) | **new** `invitation.html` | L | 2 |
| Invitation page: link doesn't work (also wrong account, with Sign out); too many attempts | **new** `invitation.html` | S | 2 |
| Sign up: arriving from the invitation page, invitation held; names if D2 | changed `sign-up.html` | S | 2 |
| Sign in: invitation held, returns to the invitation page | changed `login.html` | S | 2 |
| Waiting page and dashboard banner: names, role, "You accepted…", Decline | changed `passkey-offer.html`, `dashboard.html` | S | 2 |
| Joined: "You've joined The Moskos as a viewer" on the entity's dashboard | changed `dashboard.html` | S | 2 |
| DESIGN flows 5.1, 5.7, 5.11, 5.15, 5.16 and spec rows | text | M | 1 and 2 |

Part 1 is about a third of the drawing. It needs the entity and member readers and the create route, but no invitation, email or new security path.

**Set at the ruling, not here:** how long an entity invitation lasts (the wording says "after it expires" until then); the send limits behind C6; whether viewers see the full members list (product manager, inventory Q7).
