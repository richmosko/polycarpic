# POLY-129 / POLY-174 — seceng review of the drawn screens @ fd7ea68e

Checked DESIGN §5.17, `entities-access.html`, `invitation.html`, `invitation-email.html` and the README's 55 states against
`design-conditions.md` C1–C26 and Addenda 1–4 (as decided). Read from the page text and the HTML; captures used for layout only.

**Result: 2 fails, both wording; everything else passes.** Three notes for the build follow; they are not design fails.

## Fails

- **F1 (A2.5) Two owners: the offer on a non-owner row.** §5.17 says: "On an entity with two or more owners, Invite member and the
  owner rows' actions show unavailable with the reason". The database refuses *every* new invitation on such an entity, and an
  offer is an invitation, so **Offer a role on a viewer's or manager's row** is refused too. The `#multi-owner` state draws no
  non-owner member, so it does not show this. Fix: "Invite member, Offer a role on every row, and the owner rows' actions show
  unavailable…", and add a viewer row to `#multi-owner` with Offer a role disabled under the same reason. Lower and Remove on a
  non-owner row stay available (the database allows them).
- **F2 (C1) Who sees an offer's second line.** §5.17 says "A member with an open offer carries a second line, 'Offered manager ·
  expires Dec 7'…", and the page comment says "Owners and managers see every seated member". Neither says managers do not see that
  line. An open offer is a pending invitation, which only owners see (C1). The drawn manager view shows none, which is right; the
  text must say so: "The offer line is shown to owners, and to the member on their own row; managers and other viewers do not see
  it."

## Passes, by condition

| Condition | Result | Where |
|---|---|---|
| C1 owners only see invitations | pass (see F2) | "Only owners see these" eyebrow |
| C2 owner's statuses, nothing about the account | pass | `#pending`; all six statuses, address and role only |
| C3 same answer for every address; already a member | pass | "Invitation sent to ana@example.com. It expires after 7 days."; "Already a member. To offer another role, use Offer role on their row." |
| C4 withdraw, nobody emailed | pass | "…Nobody is emailed." |
| C5 resend / re-invite kill the old link | pass | "Resend and Re-invite send a new link and stop the old one." |
| C6 send limit | pass | "You’ve sent as many invitations as you can for now. Try again tomorrow." |
| C7 | removed (A2) | no raise-refused message drawn |
| C8–C10 email: fixed text, two names, one link, one email for all | pass | `invitation-email.html` has one link per email; "If you don’t have an account yet, you’ll create one." |
| C11 opening a link does nothing | pass | "Opening a link never does anything by itself." |
| C12 token handling | pass | read once, cleaned, no referrer, never cached; survives only in memory or an unreadable cookie (page comment) |
| C13 / D2 no names before sign-in | pass | `#signed-out` and `login.html#invitation-held` name nothing |
| C14, C20, D5 Accept before set-up, new accounts too | pass | `#invite-new`, `#invite-setup` |
| C15, C16, D3 names, role, what it allows, only to the invited address | pass | `#invite` terms list |
| C17, A4.1 Accept with Confirm it's you, 5-minute window | pass | "A check from the last 5 minutes counts and the dialog is skipped" |
| C18, D4 wrong account refused | pass | `#wrong-account` is the C24 text plus the person's own address and Sign out |
| C19 already joined | pass | `#already-joined`, only for the account that joined |
| C21 nothing of the entity before set-up | pass | waiting page and banner only |
| C22, D6 decline only signed in; no email | pass | "Without an account, ignoring the email is the way to say no" |
| C24 one text | pass | `#link-dead` and `#wrong-account` share the text; signed in, every dead cause gets the same Sign out variant (page comment) |
| C25 send same for every address | pass | as C3 |
| C26 rate limits | pass | `#too-many` |
| A1.1 one invitation page, branches on session | pass | `/invitation`; sign-in alone accepts nothing |
| A1.2 owner sees accepted-waiting; declined distinct | pass | `#pending` |
| A1.5 decline asks no check | pass | "needs no check" |
| A1.6 / A2 expiry 7 days | pass | everywhere |
| A2.1 roles above only; member picked, no address typed | pass | row menu, `#offer-role` |
| A2.3 offer page; owner duties | pass | `#offer`, `#offer-owner`; in-app Accept on an owner offer goes through View offer first |
| A2.4 lower/remove withdraws offers | pass | "Their offer of owner was withdrawn." |
| A2.5 two owners | **fail F1** | |
| A2.6 owner-offer warning | pass | "If they accept, you’ll share ownership…" |
| A2.7 one live offer per member | pass | "a new one replacing the old" |
| A2.8 what the owner sees of offers | pass (see F2) | |
| A2.9 / D8 cap at account creation | pass | `sign-up.html#cap`; "Couldn’t join: the new-account limit is reached" |
| A3 | dropped (A4) | no "Email me the link again" drawn |
| A4.2 link path needs the check too | pass | one Accept rule for every path |
| A4.3 no multi-factor: set-up is the check | pass | `#offer-no-mfa`, `#invite-setup` |
| A4.4 provider-only | pass | `#invite-provider`: "Sign in with Google again to confirm…" |
| A4.6 in-app offers only after sign-in | pass | notices, banners, own row |

## Ruling: may `app.my_waiting_invitations()` return the role?

**Yes.** D3 (accepted) lets the signed-in invited account see the role before set-up, and the email already carries it. Add one
column, `role`, from the fixed set viewer / manager / owner; the page turns it into the fixed sentence. Everything else of its
ruling stands: rows claimed by the marker user only, unrevoked, unaccepted, with an entity; names capped at 80 characters; at most
10 rows; no ids, members or amounts; grant snapshot and catalog pins; the tests that another user's, a revoked and an accepted row
return nothing.

## Notes for the build (not design fails)

- **N1 The in-app list needs a second reader.** `my_waiting_invitations()` covers accepted-and-waiting rows only. The notices and
  banners of unaccepted invitations and offers (A4.6) need a reader matched to the signed-in account's own address: unclaimed,
  unrevoked, unexpired rows, returning entity name, inviter name, role and expiry with the same caps, and an id usable only by that
  account. Accept and Decline by that id must re-check the address under the lock. Shape and grants at the ruling.
- **N2 "Signing out keeps the invitation."** The held code survives the sign-out and the next sign-in by the C12 mechanism only
  (memory or an unreadable short-lived cookie), never a URL or local storage, and is dropped once the page has used it, whichever
  account signs in.
- **N3 Today's link points at `/sign-up?invitation=`.** `invitationLink()` must point at `/invitation`; the hand-off from the
  invitation page to Sign up and Sign in must not put the code back into a URL.

## Re-check (123ead39 and 9a704190)

| Item | Result | Where |
|---|---|---|
| F1 two owners: Offer a role on every row | pass | §5.17: "Invite member, Offer a role on every row, and the owner rows' actions show unavailable with the reason"; `#multi-owner` adds viewer Kai Mosko with Offer a role `aria-disabled` and "With two owners, offers need co-owner approval, which isn’t available yet."; Remove on that row stays live, as the database allows |
| F2 offer line hidden from managers | pass | §5.17: "The offer line is shown to owners, and to the member on their own row; managers and other viewers do not see it." |
| Confirm it's you alternatives (`.alt-methods`) | pass | layout only: "Use a passkey instead" and "Use a backup code" become a matched pair of buttons in settings, invitation and entities-access; no method added or removed, no wording or flow change |

No open fails.
