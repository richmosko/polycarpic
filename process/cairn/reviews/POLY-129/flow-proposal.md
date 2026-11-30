# POLY-129 — the invitation experience, in words

ux-designer, for the Principal's review before anything is drawn. Points marked **[seceng]** depend on `design-conditions.md`; points marked **[code]** depend on `inventory.md`.

## What "accepting an invitation" means

An invitation is an offer from an entity's owner: "join *this entity* as *this role*." **Accepting is pressing Accept on the invitation page, which names the entity, the person who invited you and the role.** It is always your own deliberate choice, made before anything else is asked of you, and you can press Decline instead. Accepting is not the same as getting in: you are **in** (you see the entity, in the switcher and on its dashboard) once you have accepted *and* multi-factor authentication is on for your account. If it is already on, accepting gets you in at once. If not, Polycarpic asks you to set it up straight after you accept, and you are in the moment it is done. Multi-factor authentication protects the entity's books; it never stands between you and reading what the invitation is.

One page carries this for every case below: **the invitation page**, opened from the email link.

## A. The owner

1. **Entities** (sidebar). Each entity is a card; the person's own Person is always there.
2. **New entity** → dialog: Name, Type, Tax classification. Each type has one line: *Person* — one individual's own accounts. *Trust* — assets held in trust, with its own tax. *Business* — a company or sole proprietorship. *Household* — groups people and businesses and can hold joint accounts. *Holding* — groups entities for a holding structure. **Create** → the card appears; the creator is its owner and founder. (No multi-factor authentication yet: the existing "Set up multi-factor authentication first" page opens instead, then returns here.)
3. **Members** on each card: name or email, role, and a status badge: *Invited* (sent, not answered, with "expires Dec 14"), *Accepted — setting up multi-factor authentication* **[seceng: may the owner see this step?]**, *Declined*, *Expired*. Joined members show their role only.
4. **Invite member** → dialog: Email, then Role as three radio cards, one line each:
   - *Viewer* — sees balances, activity and reports; changes nothing.
   - *Manager* — records and edits transactions and accounts; cannot change who has access.
   - *Owner* — everything a manager does, plus inviting and removing members and closing the entity.
   One sentence below: "They'll see who invited them and to what, and choose to accept. Before they can open the entity, they set up multi-factor authentication." **Send invite** (or **Request invite** on a multi-owner entity, flow 5.12). The row appears at once as *Invited*.
5. **Revoke** on a pending row → confirm "Revoke the invitation to jo@example.com? The link stops working at once." → row gone; nobody is told.
6. **Raise refused.** Changing a member's role to manager or owner when they have no multi-factor authentication shows, in the role control's place: "Alex Rivera can't become a manager yet: they haven't set up multi-factor authentication. They stay a viewer. Ask them to set it up in Settings, then change their role again." See choice A6.

## B. A new person, from the email link

1. Email: "Sam Mosko invited you to The Moskos on Polycarpic" → **View invitation**.
2. **Invitation page**, signed out: "Sam Mosko invited you to **The Moskos** as a **viewer**." The viewer line from A4. "Joining asks you to set up multi-factor authentication: a quick check it's really you, usually Face ID or your fingerprint." Buttons: **Accept and create account** · Decline · small "Already have an account? Sign in to accept."
3. Accept → **Sign up**, invitation panel reads "You're accepting Sam Mosko's invitation to The Moskos." Then the one choice (Google, GitHub, or email and password) → account created. **Accepted here.**
4. Straight into multi-factor authentication set-up (password, emailed code, passkey or app). No "Not now" page in between.
5. Done → **in**: The Moskos' dashboard, with "You've joined The Moskos as a viewer."
   If they close the tab at step 4: next sign-in shows the waiting page, "You accepted Sam Mosko's invitation to The Moskos. Set up multi-factor authentication to open it," and their own dashboard carries the same banner.

## C. An existing user who has multi-factor authentication

1. Email link → **invitation page**.
   - **Signed in**: names entity, inviter, role; "You'll join as Rich Mosko (rich@…)." **Accept** · Decline. Accept → **in** at once: The Moskos' dashboard.
   - **Signed out**: **Sign in to accept** · Decline. Sign in (password + code, or passkey) → back on the invitation page, now signed in → **Accept** → in. See choice C1.
   - **Signed in as a different account**: the page shows which account would join: "You're signed in as Pat Lee. Accept as Pat, or sign out and sign in as someone else." **[seceng: may any signed-in account accept with the token, or only one whose address matches?]**

## D. An existing user with no multi-factor authentication (own Person only)

1. Email link → invitation page (sign in first if signed out, as C).
2. **Accept** → **accepted**; the set-up dialog opens straight away over the page.
3. Done → **in**. Closed early → the waiting page and dashboard banner as in B5.

## E. Someone already seated, invited to a higher role

1. Email link → invitation page: "Sam Mosko invited you to be a **manager** of The Moskos. You're a viewer now." Manager line from A4.
2. **Accept** → with multi-factor authentication: manager at once. Without: "You stay a viewer until you set up multi-factor authentication; then you become a manager." Set-up opens; done → manager.
   (This is how an owner gets a raise to wait for the member, where a direct raise is refused. See choice A6.)

## F. Saying no, and dead links

1. **Decline** on the invitation page (no account or sign-in needed) → confirm "Decline Sam Mosko's invitation to The Moskos?" → "You declined. The link no longer works." Nothing is created.
2. The owner's row turns *Declined · Nov 30*, with Remove and Invite again; the owner gets one notice "jo@example.com declined your invitation to The Moskos." **[seceng]**
3. Ignoring it is also fine: the row turns *Expired* on its date.
4. **Expired, revoked or already-used link**: one page, one text, naming nothing: "This invitation can't be used. Invitations work once and expire after 14 days. Ask the person who invited you to send a new one." If the signed-in person already accepted it, the link just opens the entity.

## Choices for the Principal

- **Accept before or after creating the account (B).** (a) *Before*: the invitation page with names and Accept comes first, then sign-up. Needs a rate-limited lookup that turns the link's code into the two names **[seceng; POLY-88's open question]**. (b) *After*: sign-up first (no names), then the invitation page. No lookup, but the person creates an account before seeing what they are accepting, which is the confusion you named. **Recommend (a)**: it is how GitHub, Slack and Google Workspace invitations work, and the email already shows both names.
- **Accept before or after multi-factor authentication.** (a) *Accept first*, then set up. (b) *Set up first*, then accept. **Recommend (a)**, per your earlier direction: decide first, then do the work.
- **C1: after "Sign in to accept".** (a) Return to the invitation page and press Accept (two clicks, consent made while signed in). (b) Signing in completes the acceptance. **Recommend (a)**; it is also what seceng's rule R-22 asks for (an explicit consent by the signed-in user).
- **Where Accept lives.** (a) Its own page (above). (b) A banner on the dashboard with Accept/Decline. **Recommend (a)** for the link; the dashboard banner only points to that page when an accepted invitation still waits for set-up.
- **A6: refused raise.** (a) The message only. (b) The message plus **Invite as manager instead**, which sends an invitation that waits for their set-up (case E). **Recommend (b)**.

## Screens

**Changed:** `entities.html` (create dialog type lines; members list status badges; invite dialog role cards and sentence; revoke confirm; refused-raise message), `sign-up.html` (invitation panel names entity and inviter; "Accept and create account"), `passkey-offer.html#invitation-waiting` and `dashboard.html#invitation-waiting` (name entity and inviter, "You accepted …"), `login.html` ("Sign in to accept" context line), the invitation email in flow 5.16 ("View invitation" instead of "create your account", so it fits existing users), flows 5.1, 5.7, 5.11, 5.15, 5.16 text.
**New:** `invitation.html` — states: signed out; signed in with multi-factor authentication; signed in without; already seated, higher role; different account; declined; can't be used. Owner notices for declined and joined.
