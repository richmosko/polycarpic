---
id: POLY-174
title: Offers: invite, accept, role changes
status: todo
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
labels: [story, tenancy, security]
priority: P1
pr: null
created: 2026-11-30
updated: 2026-11-30
---

Part 2 of the Entities work, split from POLY-129 by the Principal on 2026-11-30: everything about offers. An owner invites an address to an entity or offers a seated member a higher role; the person sees the offer, accepts or declines, and is seated (after multi-factor authentication set-up if they have none). The design is drawn and reviewed once for both parts under POLY-129; this issue builds to it and starts straight after POLY-129 merges.

Sources, all under `process/cairn/reviews/POLY-129/`: `flow-proposal.md` (the approved flow), `design-conditions.md` (seceng's conditions and addenda), `inventory.md` (what exists). Decisions: `process/DECISIONS.md` 2026-11-30, "More access is always an offer the person accepts". The comments on POLY-129 from POLY-88, POLY-90, POLY-169 and POLY-91 about invitations apply here.

## Acceptance criteria

- [ ] An owner invites an address as viewer, manager or owner from the Entities screen; the send answers the same whether or not the address has an account; the invitation email goes out with one link.
- [ ] A new person follows the link, creates an account, sees the offer (entity, inviter, role, what it allows), accepts, sets up multi-factor authentication and is seated; nothing names the entity or inviter before they are signed in as the invited address.
- [ ] An existing user accepts an offer and is seated at once with multi-factor authentication on, or after set-up without it; a wrong account cannot accept.
- [ ] A seated member's role goes up only by an offer the member accepts; lowering or removing withdraws their offers.
- [ ] Decline, revoke or withdraw, expiry after 7 days and every dead link behave as designed, and the owner's members list shows each pending state.
- [ ] The send caps and the cap on new accounts per user hold, with the designed messages.
- [ ] The database refuses a direct raise: an UPDATE by `poly_app` that raises a membership role is refused with a fixed SQLSTATE and message (test shown red first); a seat or raise by `poly_govern` for an accepted invitation passes (seceng S2, `process/cairn/reviews/POLY-129/seceng-conditions.md`).
- [ ] The criteria are restated from the approved design and the ruling when this issue starts.

## Comments

### @team-lead — 2026-11-30

Follow-up noted by the Principal (2026-11-30): the expiry is 7 days for now; ideally the inviter chooses it. Not in this issue's scope; revisit later.
