# POLY-129 — the invitation experience, in words

ux-designer. The flow and its definition of accepting are approved by the Principal (`process/DECISIONS.md`, "More access is always an offer the person accepts"), as are D1–D6, D8 and the split: **POLY-129** builds Part 1 and **POLY-174** builds Part 2 (table at the end); both are drawn for one review. Built on seceng's `design-conditions.md` (C1–C26 and addenda 1, 2 and 4) and architect's `inventory.md`. Three items in Addendum 4 are still with the Principal; this version is written as if they are accepted, and each place that depends on them is marked **[P1]**, **[P2]** or **[P3]** (section G).

## What "accepting" means

A person only ever gains access to an entity by accepting an **offer**. An invitation to a new member and a raise of an existing member are the same thing: the owner offers a role on an entity to one email address. **Accepting is pressing Accept, signed in as that address, and then confirming it's you.** Accept sits on the invitation page and on the offer's notice, banner and row in the app; each shows the entity, who made the offer, the role and what it allows. Confirming means the step-up check the app already uses for risky actions, Confirm it's you: password and code, or a passkey (a check from the last 5 minutes counts **[P3]**). Someone with no multi-factor authentication yet confirms by setting it up: Accept opens set-up, whose emailed code is the check. With the check passed, the role takes effect at once; for someone setting up, the moment set-up is done. Opening an emailed link never does anything by itself; it only opens the invitation page. You always decide first, then confirm. Lowering a role and removing a member are the owner's direct actions and ask nothing of the member.

## A. The owner

1. **Entities** (sidebar): one card per entity; your own Person is always there.
2. **New entity** → dialog: Name, Type, Tax classification. One line per type: *Person*: one individual's own accounts. *Trust*: assets held in trust, taxed on its own. *Business*: a company or sole proprietorship. *Household*: groups people and businesses and can hold joint accounts. *Holding*: groups entities for a holding structure. **Create** → the card appears and the entity joins the top bar's entity switcher; you are its owner and founder. Any signed-in person with multi-factor authentication may create one. (Without it: the existing "Set up multi-factor authentication first" page, then back here.)
3. **Members** on each card: name and role for everyone seated. Owners and managers see every member; a viewer sees only their own row (inventory Q7, for the ruling). Owners also see open invitations and offers (managers and viewers see none, C1):
   - a new person's row: address, role, date sent, status *Sent · expires Dec 7*, *Accepted, waiting for multi-factor authentication*, *Declined*, *Expired*, *Cancelled*, or *Couldn't join: the new-account limit is reached* (C2, A2.9);
   - a seated member's row carries a second line under their role: *Offered manager · expires Dec 7* with Withdraw, *Accepted manager, waiting for multi-factor authentication*, then *Declined*, *Expired* or *Cancelled* (A2.8). Nothing else about the member's sign-in methods.
4. **Invite member** → dialog: Email, then Role as three radio cards, one line each:
   - *Viewer*: sees balances, activity and reports; cannot change anything.
   - *Manager*: records and edits transactions and accounts; cannot change who has access.
   - *Owner*: everything a manager does, plus inviting and removing members and closing the entity.
   Below: "They'll see who invited them and to what, and choose whether to accept. Before they can open it, they set up multi-factor authentication if they haven't." **Send invite** → Confirm it's you, as for every grant of access (flow 5.11) → "Invitation sent to jo@example.com", the same whether or not that address has an account (C3, D1). An existing member's address answers "Already a member. To offer another role, use Offer role on their row." Too many sends: "You've sent as many invitations as you can for now. Try again tomorrow." (C6; offers count too).
5. **On a member's row**, three actions:
   - **Offer role** (owners only; only roles above the member's current one are listed; a viewer gets Manager and Owner, a manager gets Owner, an owner gets none) → "Offer Alex Rivera the manager role?" with the manager line and "They'll be asked to accept. Until then they stay a viewer. The offer expires after 7 days." → **Send offer** → Confirm it's you. The owner picks the member and the role and never types an address (A2.1). There is one live offer per member: a new one replaces the old, which is withdrawn (A2.7).
     For **Owner** the dialog adds, before Send: "If they accept, you'll share ownership: changes to owners will need both of you, and your other pending invitations will be cancelled." (A2.6).
   - **Lower role** applies at once, with a confirm that says what they lose.
   - **Remove** applies at once, with a confirm.
   Lowering or removing a member also withdraws any offer to them on this entity, including one accepted and waiting for set-up; the confirm says so, and afterwards "Their offer of manager was withdrawn." (A2.4).
6. **Withdraw** an open invitation or offer → "Withdraw the invitation to jo@example.com? Its link stops working and it disappears from their account at once." (or "the offer of manager to Alex Rivera") → gone; nobody is emailed (C4). **Resend** on a live one and **Re-invite** / **Offer again** on an expired or declined one send a new email; the earlier link stops working (C5).
7. **Two or more owners** (until co-owner approval, POLY-112): Invite member and Offer role show as unavailable, never as a control that fails on press, with "With two owners, invitations need co-owner approval, which isn't available yet." Lower role and Remove follow the same rule wherever the database refuses them on a multi-owner entity (A2.5). When an owner offer is accepted and the entity goes from one owner to two, every other open invitation and offer the sender made turns *Cancelled: the entity now has two owners* (A2.6).

## B. A new person, from the email link

1. Email: subject "Sam Mosko invited you to The Moskos on Polycarpic"; body names the role, says multi-factor authentication will be asked for, "Open this link to accept. If you don't have an account yet, you'll create one. Invitations expire after 7 days." One link, nothing else (C8–C10).
2. The link opens the **invitation page**. Signed out it names nothing (D2): "You've been invited to Polycarpic", over two side-by-side cards, a choice, not steps: **I'm new: create an account** · **I have an account: sign in**. The invitation is kept for whichever the person picks (C12).
3. **Create an account** → Sign up with the invitation held ("Your invitation is ready"), then the one choice: Google, GitHub, or email and password. A new account claims the invitation only with the link's code (A4.5).
   At the inviter's new-account cap (D8): nothing is created, and Sign up shows one caution note, "This invitation can't create a new account right now. Ask the person who invited you." The invitation stays live until it expires, so the same link works if the operator raises the cap. The owner's row reads *Couldn't join: the new-account limit is reached*, and a notice to the owner says the same.
4. Account created → back on the **invitation page**, signed in as the invited address: "Sam Mosko invited you to **The Moskos** as a **viewer**. Viewers see balances, activity and reports and cannot change anything." "Joining asks you to set up multi-factor authentication next." **Accept** · Decline (D5).
5. Accept → the set-up dialog opens over the page (password, emailed code, passkey or app). Its emailed code is the check (A4.3).
6. Done → **in**: The Moskos' dashboard, "You've joined The Moskos as a viewer."
   Left before accepting: the invitation stays in the app (G) until it expires. Left after accepting, before set-up finished: each sign-in shows the waiting page, "You accepted Sam Mosko's invitation to The Moskos (viewer). Set up multi-factor authentication to open it." with Set up and Decline; their own dashboard carries the same banner (C20, D3). An accepted invitation waiting for set-up does not expire.

## C. An existing user who has multi-factor authentication

1. They find it **in the app** (G) or by the **email link**.
   - **Signed in as the invited address**: the invitation page or the notice (names, role, what it allows). **Accept** → **Confirm it's you**, titled "Accepting the viewer role on The Moskos needs a fresh check": password and code, or a passkey (A4.1). A check from the last 5 minutes counts, and the dialog is skipped **[P3]**. → **in** at once: The Moskos' dashboard.
   - **Google- or GitHub-only account** (no password): Confirm it's you offers a passkey, or the code or a backup code if they signed in under 5 minutes ago. Otherwise it reads "Sign in again to confirm" with **Continue with Google** (or GitHub); after the provider they return to the dialog for the code, then Accept completes (A4.4).
   - **Signed out**: the two cards (B2); **I have an account: sign in** → back on the invitation page → **Accept** → Confirm it's you (a sign-in does not count as the check, so this asks once: process/DECISIONS.md 2026-12-01, POLY-174) → in. Signing in alone accepts nothing.
   - **Signed in as another account**: no names, no Accept; the text every unusable link gets (F4), with **Sign out**, which leads to Sign in with the invitation kept (D4).

## D. An existing user with no multi-factor authentication (own Person only)

1. In the app (G) or by the email link (sign in first if signed out, as C).
2. **Accept** → the invitation is bound to the account and the set-up dialog opens straight away; its emailed code is the check (A4.3). Nothing of the entity is visible yet.
3. Done → **in**. Left early → the waiting page and banner, as in B6; never seated without set-up.

## E. A seated member offered a higher role

1. The owner sends the offer (A5). The member gets the email, worded as a role change: subject "Sam Mosko offered you the manager role on The Moskos"; body "Sam Mosko offered you the manager role on The Moskos, where you're a viewer now. Open this link to see the offer, or find it in Polycarpic. Offers expire after 7 days." The offer also shows in the app (G).
2. **View offer** opens the invitation page: "Sam Mosko offered you the **manager** role on **The Moskos**. You're a viewer now." with the manager line. For an owner offer, also: "An owner counts for approvals, and the last owner can't leave the entity." (A2.3). **Accept** · Decline.
3. Accept → Confirm it's you ("Accepting the manager role on The Moskos needs a fresh check"; provider-only accounts as in C) → "You're now a manager of The Moskos." A seated member whose methods an operator reset has none: Accept opens set-up instead, "You stay a viewer until you set up multi-factor authentication; then you become a manager."; done → manager. Left early: the waiting page and banner say "You accepted the manager role on The Moskos. Set up multi-factor authentication to start."
4. Decline → "You declined. You're still a viewer of The Moskos." The owner's row shows *Declined*.
5. An owner offer accepted: the entity now has two owners; the member lands on it as owner, and the sender's other open invitations and offers are cancelled (A2.6).
6. An overlap the database already handles (someone seated between an invitation being sent and accepted): accepting a higher one gives the higher role and never lowers one; a same-or-lower one reads "You already have this access or more; nothing changed."

## F. Saying no, and links that don't work

1. **Decline** is wherever Accept is (invitation page, notice, banner, own row) and on the waiting page, signed in as the invited address → confirm "Decline Sam Mosko's invitation to The Moskos?" (or "… the manager role on The Moskos?") → "You declined." It is final, sends no email, and asks for no Confirm it's you or multi-factor authentication (C22).
2. The owner's row turns *Declined · Nov 30*, with Re-invite / Offer again, and the owner gets one notice: "jo@example.com declined your invitation to The Moskos." (A1.2).
3. No account and not interested: ignore the email; the row turns *Expired* after 7 days (D6).
4. **Expired, withdrawn, cancelled, declined, used by another account, wrong account, or garbled link**, signed in: one page, one text, naming nothing: "This invitation link doesn't work. It may have expired or been withdrawn, or it was sent to a different address. Sign in with the account for the address it was sent to, or ask the person who invited you for a new one." (C24), with "You’re signed in as …" and Sign out. Signed out, every link, live, dead or garbled, shows the two cards of B2 and the page reads nothing (POLY-174 seceng C6.1); the text appears after sign-in, or as Sign up's refusal, with nothing created. Already accepted by this account: "You've already joined The Moskos" and a link to it (C19). The same invitation gone from the app: its notice, banner and row disappear; a stale tab that presses Accept gets "This invitation is no longer available."
5. Too many attempts: "Too many attempts. Wait a minute and try again." (C26).

## G. Finding invitations and offers in the app

A signed-in account sees its own unaccepted invitations and offers in the app, each with Accept and Decline (A4.6). Before sign-in, nothing is shown (D2).
1. A **notice** in Notifications (the avatar popover, where approval requests already arrive): "Sam Mosko offered you the manager role on The Moskos. Expires Dec 7." (or "… invited you to The Moskos as a viewer."), with **View offer** · **Accept** · Decline. Accept opens Confirm it's you directly; for an owner offer, Accept goes through View offer first, so the owner's duties are read before the check.
2. A **banner**: for a seated member, on the offer's entity dashboard ("You have an offer of the manager role here. View offer · Accept"); for someone not yet a member, on their own dashboard ("Sam Mosko invited you to The Moskos as a viewer. View · Accept"). Only to that person.
3. For a seated member, their own row in the members list: "Offered manager" with View offer · Accept.
View offer opens the invitation page from the app, without the email link. The email and the app lead to the same page and the same check.

## For the Principal (from Addendum 4; written as accepted)

- **[P1] New rule, replacing "every claim needs its token" (2026-11-28):** "A new account claims an invitation only with its token. An existing account accepts an invitation sent to its own address only by passing Confirm it's you, or, without multi-factor authentication, by completing its first set-up, which emails a code to that address." seceng recommends it. Attacker's reach, in seceng's words: "the attacker needs the session and the second factor itself (the phone, the passkey's device or a backup code); a session and the mailbox together are no longer enough." ux agrees.
- **[P2] Drop "Email me the link again".** With Accept in the app it only sends mail; one less way to make Polycarpic send email. seceng recommends dropping it; ux agrees, and it is absent above.
- **[P3] A Confirm it's you from the last 5 minutes counts**, as for every other step-up action, so someone who has just signed in, or just confirmed, is not asked twice. The stricter choice is to always ask at Accept: one prompt more, nothing to build. seceng and ux recommend the 5-minute window for consistency with export, purge and provider linking.

## Screens and states, sized

S = a state on an existing screen or a line of text; M = a new dialog or several states; L = a new page with many states. **Part 1 → POLY-129**: an owner creates an entity and sees and manages its members, with no offer of any kind. **Part 2 → POLY-174**: every invitation and offer.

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
| In the app (G): notice, banner (member's entity / own dashboard), own-row line, each with View offer · Accept · Decline | changed `entities.html`, `dashboard.html`, notifications | M | 2 |
| Confirm it's you, accepting: the titled variant; a provider-only account's "Sign in again to confirm" | changed `second-step-dialog.html` | S | 2 |
| Emails: invitation and role offer (subject, body per role, one link) | flow 5.16 text | S | 2 |
| Invitation page, signed out: "You've been invited to Polycarpic" and the two cards | **new** `invitation.html` | S | 2 |
| Invitation page, signed in: invitation with and without multi-factor authentication; role offer with and without, owner duties; declined; already joined; no longer available; overlap lines | **new** `invitation.html` | L | 2 |
| Invitation page: link doesn't work (also wrong account, with Sign out); too many attempts | **new** `invitation.html` | S | 2 |
| Sign up and Sign in: invitation held, return to the invitation page; Sign up's new-account cap note (D8) | changed `sign-up.html`, `login.html` | S | 2 |
| Waiting page and dashboard banner: names, role, "You accepted…", Decline; the role-offer wording | changed `passkey-offer.html`, `dashboard.html` | S | 2 |
| Joined / now a manager lines on the entity's dashboard | changed `dashboard.html` | S | 2 |
| DESIGN flows 5.1, 5.7, 5.11, 5.12, 5.15, 5.16 and spec rows | text | M | 1 and 2 |

Part 1 is about a third of the drawing. It needs the entity and member readers, the create route and lower/remove, but no offer, email or new security path.

**Set at the ruling, not here:** the send limits and the new-account cap behind C6 and A2.9 (instance settings); whether viewers see the full members list (inventory Q7). Letting the inviter choose the expiry comes later.
