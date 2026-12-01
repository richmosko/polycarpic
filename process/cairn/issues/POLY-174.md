---
id: POLY-174
title: Offers: invite, accept, role changes
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, apps/auth/**, apps/worker/**, packages/**, tests/**, infra/**, docs/**, process/**, layers.json, eslint.config.js, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .github/workflows/**, .gitignore, scripts/layers/**, .gitleaksignore]
labels: [story, tenancy, security]
priority: P1
pr: null
created: 2026-11-30
updated: 2026-12-01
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

### @team-lead — 2026-11-30

From POLY-129 (2026-12-01), to fold into this issue's design and build: (1) a provider-only (Google or GitHub) account that meets Confirm it's you is sent to "sign in again" and returns to /settings/second-step, not to the page and action it came from (Entities lower/remove today; Accept here, A4.4). Fix the return once for both, with a fixed list of return paths. (2) The New entity dialog's opening state (no type selected, "Choose a type.") and the card sort rule are built but not yet drawn in DESIGN; ux adds them at its next touch. (3) There is no way for a member to lower or give up their own role (leave an entity); SECURITY's matrix lists it. Decide here or file it. (4) The sidebar wordmark reads "polycarpic" in the app and "Polycarpic" in the drawings (app-wide).

### @team-lead — 2026-12-01

Feature started. Branch: `feature/poly-174-offers-invite-accept`.

### @team-lead — 2026-12-01

Lead decisions at the start (the Principal granted "accept all your recommendations" for this loop, 2026-12-01). Decided:
1. A member lowering or giving up their own role (leave an entity) is NOT built here: it is not drawn and needs its own rules (last owner, founder, own Person). Filed as a follow-up at the close. The ruling leaves the own-row refusal from POLY-129 as it is.
2. The provider-only return fix is in scope, once for both Lower/Remove and Accept, with a fixed list of return paths (seceng rules the list).
3. The New entity dialog's opening state, the card sort rule and the wordmark's case go to ux under POLY-174c; a one-line app change for the wordmark may ride with POLY-174f.
4. Expiry stays 7 days; inviter-chosen expiry is out of scope.
5. Co-owner approval (POLY-112) is unbuilt: two-owner entities show Invite and Offer role as unavailable, as drawn.
Not decided here: the send caps and the new-account cap values, and whether viewers see the full members list (both set at the ruling); any risk acceptance (the Principal's).
Order: seceng's conditions (174b) and ux's additions (174c) land before the architect's ruling (174a) is final; qa and builders are spawned after seceng has read the ruling.

### @team-lead — 2026-12-01

Lead decisions on seceng's conditions (`reviews/POLY-174/seceng-conditions.md` @ 61cef464), team-lead under the Principal's delegation for this loop. Decided:
1. C6.1 is accepted: a signed-out visitor sees "You've been invited to Polycarpic" and the two cards for every token, live or dead, and the page reads nothing from the database. The one dead-link text (F4) appears after sign-in, or as the sign-up refusal. This replaces F4's signed-out case; ux updates the drawing and wording. Passed over: showing the dead-link text signed out, which tells anyone holding a link whether it is still live.
2. The cap values in §4 are accepted as recommended (10 sends a day per sender, 3 a day per address, 20 live per entity, 5 new accounts per user, 50 a day per instance), as instance settings.
Not decided here: anything seceng marks as a risk acceptance.

### @team-lead — 2026-12-01

Lead decision (DECISIONS 2026-12-01, "An ordinary sign-in does not count as Confirm it's you at Accept"): after a sign-in, including a provider-only account's "sign in again" return, the press opens Confirm it's you once (code, backup code or passkey). seceng's recommendation, taken. Not decided: making a sign-in count as the check; that is a follow-up with its own security review. seceng's conditions for the tab-held pending action (page key, action name and ids only; used once; dropped after 10 minutes, on Cancel or on a different account; target re-read from the server) stand as its ruling.
