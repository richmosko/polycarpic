# POLY-174 (Part 2): every user-facing string

ux-designer. One file for the builders and qa to copy from. Each line names the drawn state it comes from; the drawings are in `docs/DESIGN/styled-screens/` and DESIGN index.html 5.17 is the prose. Names and dates are the drawings' examples: **Rich Mosko** (inviter), **Family Trust** (entity), **Alex Rivera** (a viewer), **Jo Lee** (a manager), **ana@example.com** (an address), **Dec 7** (expiry). `<role>` is the lower-case role name in a sentence (viewer, manager, owner) and the capitalised one on a badge or a card. Apostrophes and quotes are typographic (’ “ ”), as drawn. Where a string differs from POLY-129's `part1-wording.md`, this file is the one for Part 2.

## 1. Entities, the owner (`entities-access.html`)

### Part 1 lines that change in Part 2

| Where | Part 2 text |
|---|---|
| Only-you note (`#only-person`) | Only you. Invite someone, or create a Person, Trust, Business, Household or Holding to share. |
| New entity subtitle (`#new-entity-start`, `#new-entity`) | Each entity keeps its own books. You can share it with others once it exists. |
| Card foot button (every owner card) | **Invite member** (outline, `user-plus`) |
| Row menu, viewer row | Offer a role · Remove from Family Trust |
| Row menu, manager row (`#row-menu`) | Offer owner role · Lower to viewer · Remove from Family Trust |
| Lower confirm body (`#lower-confirm`) | Jo Lee will no longer be able to record or edit transactions on Family Trust. They keep read access. Any open offer to them on Family Trust is withdrawn. |
| Lower confirm note | This applies at once. To give the role back later, offer it to them; they accept it themselves. |
| Remove confirm body (`#remove-confirm`) | Jo Lee loses access to Family Trust at once. Their own entities are not affected. Any open offer to them on Family Trust is withdrawn. |
| After lower/remove, an offer was open (`#offer-withdrawn`) | appends: ` Their offer of owner was withdrawn.` e.g. "Jo Lee is now a viewer of Family Trust. Their offer of owner was withdrawn." |

Unchanged from Part 1: the Lower/Remove titles, buttons, Confirm it's you subtitles and buttons, the after lines, "Choose a type.", the type and tax lines, "Owners and managers see the full members list.", and the owner-row reason.

### Invite member (`#invite`, `#invite-confirm`, `#invite-sent`, `#invite-member`, `#invite-limit`)

- Title: **Invite a member to Family Trust**
- Fields: **Email** · **Role** (three cards)
- Role cards, also used on the Offer dialog, the invitation page and in emails:
  - **Viewer**: Sees balances, activity and reports. Cannot change anything.
  - **Manager**: Records and edits transactions and accounts. Cannot change who has access.
  - **Owner**: Everything a manager does, plus inviting and removing members and closing the entity.
- Sentence under the cards: They’ll see who invited them and to what, and choose whether to accept. Before they can open it, they set up multi-factor authentication if they haven’t. The invitation expires after 7 days.
- Buttons: Cancel · **Send invite**
- Confirm it's you subtitle: Inviting a member to Family Trust needs a fresh check. You won't be asked again for 5 minutes. Button: **Confirm and send**
- Sent (`role="status"`, `mail-check`): Invitation sent to ana@example.com. It expires after 7 days. *(Same text whether or not the address has an account.)*
- Already a member (field error, `role="alert"`): Already a member. To offer another role, use Offer a role on their row.
- Send cap (dialog error): You’ve sent as many invitations as you can for now. Try again tomorrow.

### Offer a role (`#offer-role`, `#offer-owner`, `#offer-confirm`)

- Title: **Offer Alex Rivera a role on Family Trust** (one role possible: **Offer Jo Lee the owner role on Family Trust**)
- Subtitle: Alex Rivera is a viewer now. Only roles above that are listed. (one role possible: "Jo Lee is a manager now.")
- Sentence: They’ll be asked to accept, by email and in Polycarpic. Until then they stay a viewer. The offer expires after 7 days.
- Owner offer, caution note before Send: If they accept, you’ll share ownership. Changes to owners will need both of you, and your other pending invitations will be cancelled.
- Buttons: Cancel · **Send offer**
- Confirm it's you subtitle: Offering Alex Rivera the manager role on Family Trust needs a fresh check. You won't be asked again for 5 minutes. Button: **Confirm and send**
- After: no status line; the row's second line reads "Offered manager · expires Dec 7" (`#pending`).

### Members and invitations, owner view (`#pending`)

- Invitations eyebrow: **Invitations** · Only owners see these
- Invitation row status lines, and their buttons:
  - Sent Nov 30 · expires Dec 7 — Resend · Withdraw
  - Accepted, waiting for multi-factor authentication — Withdraw
  - Declined Nov 29 — Re-invite
  - Expired Nov 22 — Re-invite
  - Cancelled: the entity now has two owners — (none)
  - Couldn’t join: the new-account limit is reached — Re-invite
- Member's second line (owners, and the member on their own row):
  - Offered manager · expires Dec 7 — Withdraw offer
  - Accepted manager, waiting for multi-factor authentication — Withdraw offer
  - Declined owner · Nov 29 — Offer again
  - Expired owner · Nov 22 — Offer again
  - Cancelled: the entity now has two owners — (none)
- Resend / Re-invite / Offer again: no dialog; after it, `role="status"`: Invitation sent again to ana@example.com. The earlier link no longer works. (offer: "Offer of manager sent again to Alex Rivera. The earlier link no longer works.") Re-invite and Offer again run Confirm it's you like a first send; Resend does too.

### Withdraw (`#withdraw-confirm`)

- Offer: title **Withdraw the offer of manager to Alex Rivera?**; body: The link we emailed stops working, and the offer disappears from Alex Rivera’s account at once. Nobody is emailed. Alex Rivera stays a viewer.
- Invitation: title **Withdraw the invitation to ana@example.com?**; body: The link we emailed stops working, and the invitation disappears from their account at once. Nobody is emailed.
- Buttons: Cancel · **Withdraw** (destructive). No Confirm it's you.
- After (`role="status"`): Invitation to ana@example.com withdrawn. / Offer of manager to Alex Rivera withdrawn.

### Two or more owners (`#multi-owner`, `#multi-owner-owner-row`)

- Card foot, under the unavailable Invite member: With two owners, invitations need co-owner approval, which isn’t available yet.
- Row menu, under the unavailable Offer a role: With two owners, offers need co-owner approval, which isn’t available yet.
- Owner row (unchanged from Part 1): With two owners, changes to an owner need co-owner approval, which isn’t available yet.

### Owner notices (`#notices-owner`, Notifications)

- Ana Silva joined Family Trust as a viewer. — meta: Joined · Dec 1
- kim@example.com declined your invitation to Family Trust. — meta: Declined · Nov 29 — **Open Entities** (the one wording for a declined invitation and a declined offer alike; no send action on the notice: the row on Entities offers Re-invite or Offer again)
- ron@example.com couldn’t join Family Trust: the new-account limit is reached. Ask the person who runs Polycarpic to raise it, then re-invite. — meta: Couldn’t join · Nov 28 — **Open Entities** (no send action on the notice; the row there offers Re-invite)
- Invitation or offer cancelled by an owner offer accepted elsewhere (one notice per cancelled row, to its sender): Your invitation to ana@example.com for Family Trust was cancelled: Family Trust now has two owners. — meta: Cancelled · Dec 2. For an offer: Your offer of manager to Alex Rivera on Family Trust was cancelled: Family Trust now has two owners. No button.
- Notifications, empty (any user): No notifications. (one muted line in the panel, no icon, no button)

## 2. The person offered access, in the app

- Own row line (`#member-view`): Offered manager by Rich Mosko · expires Dec 7 — View offer · Accept · Decline
- Notice (`#notices-member`): Rich Mosko offered you the manager role on Family Trust. Managers record and edit transactions and accounts. — meta: Offer · expires Dec 7 — View offer · Accept · Decline
- Notice, invitation: Jordan Park invited you to Park Household as a viewer. — meta: Invitation · expires Dec 6 — View · Accept · Decline
- Owner offer: Accept in a notice, banner or row goes to View offer first (no direct Confirm it's you).
- Dashboard banners (`dashboard.html`):
  - `#invitation-open` (own dashboard): Rich Mosko invited you to Family Trust as a viewer. Expires Dec 7. — View · Accept · Decline
  - `#offer-open` (the entity's dashboard): Rich Mosko offered you the manager role here. You’re a viewer now. Expires Dec 7. — View offer · Accept · Decline
  - `#invitation-waiting`: **You accepted Rich Mosko’s invitation to Family Trust (viewer).** Set up multi-factor authentication to open it: a quick check that it’s really you, usually Face ID or your fingerprint. — Set up multi-factor authentication · Decline
  - `#offer-waiting`: **You accepted the manager role on Family Trust.** Set up multi-factor authentication to start; until then you stay a viewer. It’s a quick check that it’s really you, usually Face ID or your fingerprint. — Set up multi-factor authentication · Decline
  - `#joined`: You’ve joined Family Trust as a viewer. Viewers see balances, activity and reports. — Dismiss
  - `#role-now`: You’re now a manager of Family Trust. You can record and edit transactions and accounts. — Dismiss
  - `#role-now`, owner: You’re now an owner of Family Trust. You can invite and remove members and close the entity. — Dismiss. (viewer never applies: an offer is always a higher role.)

## 3. The invitation page (`invitation.html`, `/invitation`)

- Wordmark: **Polycarpic**
- `#signed-out` (every link, live, dead or garbled; the page reads nothing, seceng C6.1): title **You’ve been invited to Polycarpic**; subtitle: Create an account or sign in to open the invitation. You’ll see who invited you, and to what, before you choose to accept. Cards: **I’m new here** / Create your account with Google, GitHub or your email. / **Create an account** · **I have an account** / Sign in with the account for the address this was sent to. / **Sign in**. Foot: Your invitation stays with this page while you sign in or create an account.
- Invitation, signed in (`#invite`, `#invite-new`): title **Rich Mosko invited you to Family Trust**; subtitle: Accept to see Family Trust in Polycarpic. You decide; nothing is shared until you accept. Terms: **Role** Viewer. Sees balances, activity and reports. Cannot change anything. · **From** Rich Mosko · **Expires** Dec 7, unless you accept or decline first.
  - With multi-factor authentication: Accepting asks you to confirm it’s you: your password and code, or a passkey.
  - Without: Joining asks you to set up multi-factor authentication next: a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint. It takes about two minutes.
  - Buttons: **Accept** · Decline. Foot: Signed in as ana@example.com. Not you? **Sign out**
- Role offer (`#offer`): title **Rich Mosko offered you the manager role on Family Trust**; subtitle: You’re a viewer of Family Trust now. Accept to become a manager. Terms add **Your role now** Viewer.
  - Owner offer (`#offer-owner`), note: **An owner has duties too.** An owner counts for approvals, and the last owner can’t leave the entity.
  - Without multi-factor authentication (`#offer-no-mfa`): Your account has no multi-factor authentication yet, so accepting opens its set-up. You stay a viewer until it’s done; then you become a manager.
- Confirm it's you, accepting (`#invite-confirm`, `#offer-confirm`): subtitle: Accepting the viewer role on Family Trust needs a fresh check. You won't be asked again for 5 minutes. Button: **Confirm and accept**
- Google- or GitHub-only, sign-in over 5 minutes old (`#invite-provider`): You signed in with Google more than 5 minutes ago. Sign in with Google again to confirm. You come back to this invitation to finish accepting; nothing changes until you do. Buttons: Use a passkey instead · Cancel · **Sign in again to confirm** (provider glyph). "Google" is the provider the account is linked to; "Google or GitHub" when both.
- Back after signing in again (`#invite-returned`): note: **You’re signed in again.** Nothing has changed yet. Accept to finish joining Family Trust. (Offer: "Accept to finish becoming a manager of Family Trust.") The line above Accept reads: Accepting asks you to confirm it’s you once more: the code from your authenticator app, a backup code or a passkey.
- Set-up, accepting (`#invite-setup`): title **Set up multi-factor authentication**; subtitle: You accepted Rich Mosko's invitation. Set this up to open Family Trust. Step 1 note: Next we email you a code, then you choose a passkey or an authenticator app. If you stop here, the invitation waits for you; you're never added without this.
- Set-up, accepting a role offer (no `#` of its own; `#invite-setup` with these lines): title **Set up multi-factor authentication**; subtitle: You accepted Rich Mosko’s offer of the manager role. Set this up to become a manager of Family Trust. Step 1 note: Next we email you a code, then you choose a passkey or an authenticator app. If you stop here, the offer waits for you; you stay a viewer until this is done.
- Decline (`#decline-confirm`, `#offer-decline-confirm`): title **Decline Rich Mosko’s invitation to Family Trust?** / **Decline the manager role on Family Trust?**; body: Rich Mosko will see that you declined. This can’t be undone, but they can send you a new one. Buttons: Cancel · **Decline**
- Declined (`#invite-declined`): **You declined** / Nothing from Family Trust was shared with you. Rich Mosko will see that you declined. / **Go to your dashboard**
- Declined offer (`#offer-declined`): **You declined** / You’re still a viewer of Family Trust. Rich Mosko will see that you declined. / **Open Family Trust**
- `#already-joined`: **You’ve already joined Family Trust** / This invitation was accepted from your account, so there’s nothing more to do. / **Open Family Trust**
- `#no-change`: **Nothing changed** / You already have this access or more: you’re a manager of Family Trust. / **Open Family Trust**
- `#unavailable` (also a stale tab's Accept): **This invitation is no longer available** / It was withdrawn, or it expired, while this page was open. Nothing was changed. / **Go to your dashboard**
- `#link-dead` and `#wrong-account`, signed in only and identical (expired, withdrawn, cancelled, declined, replaced, used, garbled, wrong account): **This invitation link doesn’t work** / This invitation link doesn’t work. It may have expired or been withdrawn, or it was sent to a different address. Sign in with the account for the address it was sent to, or ask the person who invited you for a new one. / You’re signed in as pat@example.com. / **Sign out** / Signing out keeps the invitation, so you can sign in with the right account.
- Signed out, a dead link shows `#signed-out` unchanged; the text above never appears to a signed-out visitor.
- `#too-many`: **Your invitation** / Too many attempts. Wait a minute and try again. / **Try again**
- After Accept takes effect: the entity's dashboard with `#joined` or `#role-now` (section 2).

## 4. Sign in, Sign up, waiting page

- Sign in, invitation held (`login.html#invitation-held`): **Sign in to open your invitation.** Use the account for the address it was sent to. After you sign in, you see the invitation and choose whether to accept.
- Sign in, after Confirm it's you's Sign in again (`login.html#confirm-again`): **Sign in again to finish.** Use the same account. Nothing has changed yet: after you sign in, you go back to finish what you started.
- Sign up, invitation held (`sign-up.html#default`): **Your invitation is ready.** We took the code from your invitation email, so there’s nothing to type. It’s checked when your account is created.
- Sign up, the line under **Create account** (`sign-up.html`, every state with the invitation held, `.auth-after`): Next you’ll see what you were invited to and choose whether to accept. Anything shared with you opens once you’ve set up multi-factor authentication: a quick check that it’s really you, usually Face ID or your fingerprint.
- Sign up, new-account cap (`sign-up.html#cap`, `role="alert"`): This invitation can’t create a new account right now. Ask the person who invited you.
- Sign up, the held invitation is dead when the account would be created (`sign-up.html#link-dead`, `role="alert"`, nothing created): This invitation link doesn’t work. It may have expired or been withdrawn, or it was sent to a different address. Sign in with the account for the address it was sent to, or ask the person who invited you for a new one.
- Waiting page, invitation (`passkey-offer.html#invitation-waiting`): title **You accepted Rich Mosko’s invitation to Family Trust**; subtitle: Set up multi-factor authentication to open it as a viewer. It’s a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint. Body: It takes about two minutes: your password, a code we email you, then your device’s prompt. As soon as it’s done, Family Trust appears. Buttons: **Set up multi-factor authentication** · Not now. Foot: Until then you see only your own account. This page comes back each time you sign in while the invitation waits. Changed your mind? **Decline it**. More than one: title "You accepted 2 invitations", subtitle "Set up multi-factor authentication to open them". No password on the account: "a code we email you, then your device’s prompt".
- Waiting page, role offer (`passkey-offer.html#offer-waiting`): title **You accepted the manager role on Family Trust**; subtitle: Set up multi-factor authentication to start as a manager. You stay a viewer until it’s done. It’s a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint. Body ends: As soon as it’s done, you’re a manager of Family Trust. Foot: This page comes back each time you sign in while the offer waits. Changed your mind? **Decline it**
- Waiting page, two or more accepted (invitations and offers together): title **You accepted 2 invitations** (any mix counts as invitations); subtitle: Set up multi-factor authentication to open them. It’s a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint. Body ends: As soon as it’s done, they all take effect. Foot: This page comes back each time you sign in while they wait. Changed your mind? **Decline one** (opens Notifications, where each has Decline). With only invitations, the foot starts: Until then you see only your own account.

## 5. Signing in again for Confirm it's you, and coming back

For a Google- or GitHub-only account whose Confirm it's you needs a fresh sign-in: Accept on the invitation page (flow C) and Lower/Remove on Entities. seceng fixes the list of return pages; this is what each looks like.

1. Confirm it's you shows the provider variant: the action's own subtitle, then the body below, Use a passkey instead, Cancel and **Sign in again to confirm** (provider glyph). "Google" is the provider the account is linked to; "Google or GitHub" when both. The first two sentences are the same everywhere; the third names where the person comes back:
   - Accept (`invitation.html#invite-provider`): You signed in with Google more than 5 minutes ago. Sign in with Google again to confirm. You come back to this invitation to finish accepting; nothing changes until you do.
   - Lower (Entities): You signed in with Google more than 5 minutes ago. Sign in with Google again to confirm. You come back to Entities to finish lowering Jo Lee to viewer; nothing changes until you do.
   - Remove (Entities): You signed in with Google more than 5 minutes ago. Sign in with Google again to confirm. You come back to Entities to finish removing Jo Lee from Family Trust; nothing changes until you do.
   - Invite member, Offer a role, Resend, Re-invite, Offer again (Entities): You signed in with Google more than 5 minutes ago. Sign in with Google again to confirm. You come back to Entities to finish; nothing changes until you do.
   - Settings (return to `/settings/second-step`): You signed in with Google more than 5 minutes ago. Sign in with Google again to confirm. You come back to Settings to finish; nothing changes until you do.
   **Sign in again to confirm** signs this session out and opens Sign in with `#confirm-again`.
2. The person signs in with the provider, then the sign-in's own code or passkey (`/sign-in/second-step`).
3. They land on the page the check was for, never on Settings:
   - **Entities** (`entities-access.html#lower-returned`): the same confirmation open ("Lower Jo Lee to viewer?" or "Remove Jo Lee from Family Trust?", unchanged), with a note above the title: **You’re signed in again.** Nothing has changed yet. Lower Jo Lee to viewer to finish. (Remove: "Remove Jo Lee from Family Trust to finish.")
   - **Invitation page** (`invitation.html#invite-returned`): the same invitation or offer, opened as View offer opens it, with the note in section 3.
4. Pressing **Lower to viewer** / **Remove** / **Accept** opens Confirm it's you once (`entities-access.html#lower-returned-you`, `invitation.html#invite-returned-confirm`), with the action's usual subtitle and button and no password field (the account has none): **Code from your authenticator app**, then Use a passkey instead · Use a backup code. A sign-in does not count as the check (process/DECISIONS.md 2026-12-01). Passing it applies the action, and the usual after line follows.
5. Cancel closes it; nothing changes and no line shows.
6. If the target changed meanwhile, nothing applies and no dialog opens; a `role="status"` line above the cards says so. Member still listed: Nothing was changed. Jo Lee’s access on Family Trust changed while you were signing in. Member or entity no longer listed (the tab holds no name to show): Nothing was changed. That member’s access changed while you were signing in; check the list below. Invitation page: `#unavailable`.
   On return from a send (Invite member, Offer a role, Resend, Re-invite, Offer again), nothing reopens and nothing typed is kept (ruling A2): the owner lands on Entities with a `role="status"` line above the cards, the same for all five: **You’re signed in again.** Nothing has been sent yet. Invite member and Offer a role open empty when pressed; the owner enters the address or role again, and the send then asks Confirm it's you once (step 4).
7. A sign-in as a different account goes to that account's dashboard; nothing is resumed.

The browser tab keeps the return page and the action still to press; the address carries no action. The tab forgets it once it is used, on Cancel, after 10 minutes, or on a sign-in as another account. (The carrier, the list and the time limit are seceng's and the architect's to rule; the words above do not depend on them.)

## 6. Emails (`invitation-email.html`)

- **Invitation.** From: Polycarpic <no-reply@…> · Subject: Rich Mosko invited you to Family Trust on Polycarpic
  - Body 1, per role: Rich Mosko invited you to see Family Trust on Polycarpic as a viewer. Viewers see balances, activity and reports, and cannot change anything. / … invited you to help manage Family Trust on Polycarpic as a manager. Managers record and edit transactions and accounts, and cannot change who has access. / … invited you to own Family Trust on Polycarpic as an owner. Owners do everything a manager does, plus inviting and removing members and closing the entity.
  - Open this link to accept. If you don’t have an account yet, you’ll create one.
  - Button: **Open the invitation**
  - Before you can open what’s shared with you, Polycarpic asks you to set up multi-factor authentication: a quick check each time you sign in that it’s really you, usually Face ID or your fingerprint on your phone. It takes about two minutes.
  - The invitation expires after 7 days. If you weren’t expecting this, you can ignore this email.
- **Role offer.** Subject: Rich Mosko offered you the manager role on Family Trust
  - Rich Mosko offered you the manager role on Family Trust, where you’re a viewer now. Managers record and edit transactions and accounts, and cannot change who has access. (owner: "Owners do everything a manager does, plus inviting and removing members and closing the entity.")
  - Open this link to see the offer and accept or decline it. You’ll also find it in Polycarpic, under Notifications.
  - Button: **Open the offer**
  - Accepting asks you to confirm it’s you: your password and code, or a passkey.
  - The offer expires after 7 days. If you weren’t expecting this, you can ignore this email; you stay a viewer.
- Variable parts: the inviter's display name and the entity's name only, plain text, control characters stripped, length-capped, never links. One link. No decline link, no unsubscribe link, no tracking image.
- **Link-shaped names (seceng M1).** In these two emails only, each name that looks like a link is replaced by a fixed fallback, on its own: the inviter by **Someone**, the entity by **an entity**. The other name stays. The inviter is always the first word of a sentence, and the entity never is, so every combination reads correctly:
  - Invitation, subject: Someone invited you to Family Trust on Polycarpic / Rich Mosko invited you to an entity on Polycarpic / Someone invited you to an entity on Polycarpic
  - Invitation, first line: Someone invited you to see an entity on Polycarpic as a viewer. Viewers see balances, activity and reports, and cannot change anything. (manager: "to help manage an entity"; owner: "to own an entity")
  - Role offer, subject: Someone offered you the manager role on an entity
  - Role offer, first line: Someone offered you the manager role on an entity, where you’re a viewer now. Managers record and edit transactions and accounts, and cannot change who has access.
  - When either name is replaced, one more line goes directly under the first: A name was left out of this email to keep it safe. You’ll see the full invitation after you sign in. (offer: "You’ll see the full offer after you sign in.")
  - Everything else in the email is unchanged. The in-app pages show the real names.

## 7. Refusals with no state of their own

- Too many attempts (any 429 other than a lock): Too many attempts. Wait a minute and try again.
- Anything else (500, no answer): That didn’t work, and nothing was changed. Try again in a minute.
- An error body is `{code}` only; the page picks the text above from the status and code, never from the server. The codes themselves are the ruling's (174a).

## 8. Wordmark

The product name is **Polycarpic**, capital P, everywhere it is shown: the sidebar brand row, the auth pages' logo, the bare `/sign-in/*` pages, the top bar's fallback title, emails and prose. The app changes; the drawings already read so.
