---
id: POLY-129
title: Entities screen: create, members, invite
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, apps/auth/**, apps/worker/**, packages/**, tests/**, infra/ci/**, docs/**, process/**]
labels: [story, tenancy]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/175
created: 2026-11-08
updated: 2026-12-01
---

Gap filed at POLY-126's trace: POLY-M1's definition of done says a user "creates an entity, and grants another user a viewer membership", and POLY-106 checks it end to end, but no issue built the screen or the API. The Entities screen per ARCH §2.4 (EntityList, MembershipList, the invite command → packages/tenancy) and DESIGN #flow-entity-membership: create a Person, Trust, Business, Household or Holding; list members with their role in force; invite a user as viewer, manager or owner. Creating an entity and granting access are forcing actions for the second step (POLY-89). The founder and multi-owner gate are POLY-90, held raises POLY-91, the cap table POLY-93; this issue only calls them.

## Acceptance criteria

Restated for Part 1 from the architect's ruling (`process/cairn/reviews/POLY-129/ruling.md` §R5 @ f709ab64) and seceng's conditions S1–S12 (`seceng-conditions.md` @ bafeaceb). The Part 1 strings are in `part1-wording.md`.

- [x] An enrolled user creates a Person, Trust, Business, Household and Holding from the Entities screen through `POST /api/v1/entities` (Zod, strict); the creator holds owner and is the founder; the card and the switcher entry appear; a name the user already has answers 409 with the drawn text. A created Person has no `self_user_id`, and the sign-up Person stays the only own Person. — entities-api.test.ts: "an enrolled user creates a person (individual)" (and the same case for trust, business, household and holding); entities-api.test.ts: "409 name_taken: the caller's own entity"; entities.spec.ts: "create: the five types, then a Business and a Person appear as cards and in the switcher"; entities.spec.ts: "a name the user already has shows the drawn text and keeps the dialog"
- [x] Entity cards list every membership. Owners and managers see every seated member with name, role and Founder; a viewer sees only their own row; a non-member gets 404 from the members route. — entities.spec.ts: "a card per membership, every member with name, role and Founder"; entities.spec.ts: "sees their own row only, the viewer note, no row menu and nobody else's name"; entities-api.test.ts: "an owner and a manager get every seated member with name, role, founder and me"; entities-api.test.ts: "404 not_found alike for a non-member, a nonexistent entity and a malformed id"; entity-members.test.ts: "S3: for a viewer, a manager, an owner, a non-member"
- [x] An owner lowers or removes a viewer or manager after the drawn confirm. The API refuses a raise, the same role, your own row, and any change by a manager or viewer (404); those users see no row menu. Both changes need a fresh step-up (seceng S13). — entities.spec.ts: "lower: the drawn confirmation; Cancel changes nothing, confirming lowers the member"; entities.spec.ts: "remove past the 5 minutes: the drawn confirmation, then Confirm it's you"; entities.spec.ts: "sees every member of the entity and no row menu"; entities-api.test.ts: "S1: a raise of a viewer to manager, and the same role"; entities-api.test.ts: "S1: your own row answers 404 and does not change"; entities-api.test.ts: "a manager or a viewer changes nobody"; entities-api.test.ts: "a manager or a viewer removes nobody, themself included"; entities-api.test.ts: "with no stamp both answer 403 step_up_required"
- [x] On a two-owner entity, the actions on another owner's row are unavailable with the drawn reason and the API answers 409 `multi_owner`; viewer and manager rows stay available. — entities.spec.ts: "on a two-owner entity the other owner's actions are unavailable with the reason"; entities-api.test.ts: "409 multi_owner for lowering or removing the other owner"; entities-api.test.ts: "viewer and manager rows stay available"
- [x] An unenrolled user who presses Create is taken through set-up first and the entity is created afterwards from what they entered; the API answers 403 `second_step_required`. — entities.spec.ts: "only their own Person; Create takes them through set-up and then creates what they entered"; entities-api.test.ts: "403 second_step_required with nothing written for an unenrolled creator of a trust (trust_grantor)"
- [x] The switcher lists every entity, ends with Manage entities, and opens the chosen entity's dashboard. — entities.spec.ts: "the switcher lists every entity, ends with Manage entities"
- [x] `openapi.json` regenerates from the registry, CI's freshness step fails when it is stale, and every /api/v1 route is registered. — registry.test.ts: "names exactly the handlers under routes/api/v1"; registry.test.ts: "openapi.json has exactly the registered operations"; openapi-contract.test.ts: "infra/ci/generated.json has a CI pair that regenerates it"; the stale-file run is `reviews/POLY-129/red-run.md` §3
- [x] /api/v1 answers 401 and 403 as JSON, and refuses a forged cross-origin form post, a foreign or missing Origin (403) and a non-JSON body (415). — entities-api.test.ts: "signed out: 401 unauthenticated on every route"; entities-api.test.ts: "while the sign-in gate holds"; entities-api.test.ts: "403 cross_origin on POST, PATCH and DELETE with no Origin header"; entities-api.test.ts: "the forged form post"; entities-api.test.ts: "415 unsupported_media_type for a urlencoded form"; web-server.test.ts: "every /api/v1 route but health, signed out"; entities.spec.ts: "the running server: a cross-origin form post is refused 403"
- [ ] An owner invites an existing user as viewer; once accepted, that user sees exactly that entity and its members list, and nothing of the owner's other entities (POLY-84 battery row). — deferred to POLY-174 (Part 2, the Principal's split of 2026-11-30)
- [ ] An invite to an email with no account issues the invitation POLY-87 accepts. — deferred to POLY-174 (Part 2, the Principal's split of 2026-11-30)

## Comments

### @team-lead — 2026-11-24

From the M1 regroup (2026-11-25; architect's and product-manager's reviews). (1) The cap table (POLY-93) moved to POLY-1.0: this screen shows no cap table and calls none; read any mention of POLY-93 here as out of scope. (2) Now blocked by POLY-90: the own-Person guard lands before the accept path this issue ships. POLY-91 before this issue is preferred (an invited viewer is otherwise marked accepted without the raise). (3) Answer at the start: does this screen's invite send email to an address with no account (POLY-144's open question; the product walk on staging needs it to). (4) The forged-form test from POLY-134 lands with this issue at the latest. Design first: the ux-designer styles the screen before the build.

### @team-lead — 2026-11-27

From POLY-90 (seceng-90, `process/cairn/reviews/POLY-90/seceng-conditions.md` §7; decided in `process/DECISIONS.md`, 2026-11-27). Two conditions on this issue. (1) A claim with no invitation token (provider callback, magic-link verify) seats viewer rows only; a manager or owner invitation needs the token on every path (SECURITY R-23). (2) Existing-user acceptance: the signed-in user accepts with the token and an explicit consent action, never an email match alone; the acceptance definer locks the entity first and is a membership write under POLY-90's rules (R-22).

### @team-lead — 2026-11-27

From POLY-90 (ruling `process/cairn/reviews/POLY-90/ruling.md` §F @ 80607cfa). The existing-user accept follows R7's order: entity lock first, the invitation marked accepted before the membership write, revoked rows refused under the lock; it fires the 1 → 2 revocation by being a membership write. This adds to the two conditions in the comment above.

### @team-lead — 2026-11-28

Correction to condition (1) in the POLY-90 comment above: the Principal replaced the viewer-only rule on 2026-11-28 (`process/DECISIONS.md`). Every claim of an invitation needs its token, for every role and on every path; the provider and magic-link paths are built to that in POLY-88. What stays here: owner-issued invitations send the token by email, existing-user acceptance takes the token plus an explicit consent action, and the page for entering a code by hand goes design-first.

### @team-lead — 2026-11-28

From POLY-88 (ux-designer-88, DESIGN flow 5.15; `process/DECISIONS.md`, 2026-11-28): the held-invitation line on Sign up shows no names until this issue. Here an invitation first names an entity, so this issue decides, with seceng at the ruling, whether a rate-limited endpoint turns a token into the inviter's name and the entity's name for that line.

### @team-lead — 2026-11-29

From POLY-169 (2026-11-30). (1) The Principal decided a viewer invitation stays claimed and pending until the invitee has a second step (`process/DECISIONS.md`, 2026-11-30); the invitee is seated in the enrolling transaction, and an enrolled user is seated at claim (seceng P1, `process/cairn/reviews/POLY-169/seceng-conditions.md` addendum A2). This screen's "once accepted" criterion and the owner's members list must show a pending invitation as pending, and the owner can revoke it. (2) No invitation email exists in the code. Its wording is in DESIGN 5.16 (ux-169); build it with this issue's invite. Whether the email may name the inviter and the entity, when no screen does before seating, is with seceng (ux-169's Q6). (3) The invite dialog's sentence about the second step is designed in `docs/DESIGN/styled-screens/entities.html`.

### @team-lead — 2026-11-29

From POLY-169 (seceng-169, 2026-11-30), conditions on the invitation email when it is built here: it may name the inviter and the entity (it goes only to the invited address). Fixed wording as in DESIGN 5.16; both names go in as plain text in the subject and the body, with line breaks and control characters stripped (so a name cannot add header lines), capped in length, never turned into a link; nothing from the inviter but their display name; no other detail of the entity; it says a second step will be asked for; it carries no link except the invitation link.

### @team-lead — 2026-11-30

Design-first requirement from the Principal (2026-11-30, during POLY-169): before any build on this issue, the ux-designer draws the whole invitation experience and the Principal reviews it. POLY-169 builds only the mechanism (a viewer invitation stays claimed and pending until the invitee has multi-factor authentication; they are seated in the enrolling transaction). What is not designed or built, and belongs here:
1. Sending an entity invitation (today only the operator's instance invitation exists).
2. The invitation email, which says who invited the person to what (wording in DESIGN 5.16; seceng's conditions are in the comment above).
3. A new person: sign-up from the link, the "invitation is waiting" page, enrolment, seating.
4. An existing user who already has multi-factor authentication: no route lets an existing account claim an invitation today (`app.claim_invitations` runs only with no user in context); the only rule is "seated at once at claim" (seceng P1, POLY-169). What they see and click is undesigned.
5. An existing user without multi-factor authentication.
6. Accept and decline as a deliberate choice. The Principal asked twice what "accepting" is; signing up with the link is the only consent today, and that does not cover an existing user. An owner's revoke is the only "no".
7. What the owner sees while an invitation is pending, and revoking it.
The Principal's words: "I'm still a bit confused on the concept of 'accepting' an invite to join an Entity. The banner on the invitation-waiting page implies that one needs to set up MFA to even see what the Invitation is. But what is the actual Invite-Accepted flow look like? And how does that look to a user who already has MFA set up?"

### @team-lead — 2026-11-30

Approved by the Principal on 2026-11-30, to be built here: the "An invitation is waiting for you" page and the dashboard banner name the entity and the inviter before the person is seated. Mechanism as seceng-169 ruled it (POLY-169, position of 2026-11-30): a definer `app.my_waiting_invitations()`, owner `poly_govern`, EXECUTE for `poly_app` only, returning `(entity_name, inviter_name)` for rows whose `claimed_user_id` is the marker user, unrevoked, unaccepted, with an entity; each name capped at 80 characters, at most 10 rows; no ids, role, members or amounts; rendered as plain text; grant snapshot and catalog pins; tests show another user's, a revoked and an accepted row return nothing. Attacker's reach, accepted: a stolen password before enrolment reads the two names; that session already reads the person's own books, and the invitation email carries both names. seceng's estimate: $10–20, unmeasured. Until this issue ships, POLY-169's page shows a count only; nobody can reach it, because no entity invitation can be sent yet.

### @team-lead — 2026-11-30

From POLY-91 (Principal, 2026-11-30: a raise for a member with no multi-factor authentication is refused, not held; DESIGN 0.24.1 @ a6b0de00). The styled screen `docs/DESIGN/styled-screens/entities.html` still draws a held raise: the Waiting badge row (line 107), the raise-cancelled notices (162–163) and the Cancel raise modal (184); its spec inventory row (design-system-spec.md line 943) and the screen caption in index.html (line 784) match the file. Redraw all three in this issue's design stage, with the refused-raise message (the owner is told the member must set up multi-factor authentication first).

### @team-lead — 2026-11-30

Update to the note above: the held-raise elements were removed from `styled-screens/entities.html`, its caption and the spec's inventory row in POLY-91 (DESIGN 0.24.2 @ df6dcc6a, 94e1bfb2). What remains for this issue's design stage is the new part only: the message an owner sees when a raise is refused because the member has no multi-factor authentication (database answer 42501 `second_step_required`), and how a claimed invitation to a higher role shows for someone already seated.

### @team-lead — 2026-11-30

Feature started. Branch: `feature/poly-129-entities-screen-invitations`. Stage 1 is design only, as the Principal required: POLY-129a (architect: what exists), POLY-129b (seceng: design conditions), POLY-129c (ux: the Entities screen and the whole invitation experience). No build sub-issue is filed until the Principal has reviewed the design; the split into one PR or two is decided at that review.

### @team-lead — 2026-11-30

Design review with the Principal, 2026-11-30, on the flow in `process/cairn/reviews/POLY-129/flow-proposal.md` @ b9789d1d. Decided so far:
- The flow and its definition of accepting are approved: Accept is a button on an invitation page that shows the offer; decide first, set up multi-factor authentication second.
- D2 no: the inviter and entity are not named before the person has signed in or signed up as the invited address ("that information is already sent in the email invite"). The signed-out page says only "You've been invited to Polycarpic"; a wrong account sees no names. No public name lookup is built.
- D1 no, D3 yes, D4 yes, D5 yes, D6 no: seceng's and ux's recommendations.
- An entity invitation expires after 7 days for now. Later, not here: the inviter chooses the expiry.
- Anyone who may invite may invite an address with no account, which creates a new account, within the caps (seceng C6) plus a low cap on how many new accounts one user's invitations can create; the number is set at the ruling, as an instance setting the operator can change (0 allowed). An invitation with no entity from the UI and the per-user allocation belong to POLY-173 (instance administration).
Still open with the Principal: A6 ("Invite as manager instead" on a refused raise) and whether to split into two PRs.

### @team-lead — 2026-11-30

Design review, continued (Principal, 2026-11-30; `process/DECISIONS.md`, "More access is always an offer the person accepts"). A6 is replaced by a wider decision: every raise of a seated member is an offer the member accepts on the invitation page (option 1 of three). The owner's screen has no direct raise, so the refused-raise message and "Invite as manager instead" are both dropped; case E in the flow becomes the normal way a role goes up. Lowering and removing stay direct. Still open with the Principal: one PR or two.

### @team-lead — 2026-11-30

Split decided by the Principal, 2026-11-30: two PRs. POLY-129 is Part 1 (the Entities screen: create an entity, entity cards, the members list, lowering a role and removing a member, the top-bar switcher; no offer, email or new security path). POLY-174 is Part 2 (everything about offers). The design is drawn and reviewed once for both, here. Criteria 2 and 3 move to POLY-174; the invite halves of criteria 4 and 5 go with them, restated at the ruling. Also confirmed: the new-account cap is checked when the account is created (D8). Not confirmed: D7. The Principal wants Accept in the app, with the person retyping their password or using their passkey, instead of requiring the emailed link; with seceng.

### @team-lead — 2026-11-30

Design review, written flow: closed. The Principal accepted the three consequences of in-app Accept (new token-rule wording, "Email me the link again" dropped, five-minute window). Flow v4 @ 8578e20d and seceng conditions @ be64959a are the approved basis; recorded in DECISIONS 2026-12-01. Next: ux draws the styled screens for both parts; the Principal reviews them before any build.

### @team-lead — 2026-11-30

Design review, drawn screens: approved by the Principal (2026-12-01) @ 9a704190. seceng's check of the screens: design-review.md, two wording fails fixed, re-check all pass @ 30391572. Plan sub-issues POLY-129b and POLY-129c closed. Open with the Principal: whether New entity may create another Person. Architect is writing the Part 1 build ruling.

### @team-lead — 2026-11-30

Lead decision (2026-12-01), amending ruling.md §R3 and criterion 7: the OpenAPI file is `apps/web/openapi/openapi.json`, in its own directory, because `check_dist_freshness.py` compares trees and a single-file output always reads fresh (shown by backend-129's probe). The checker fix is on POLY-143. Error codes the ruling left unnamed: 415 `unsupported_media_type`; a foreign or missing Origin answers 403 `forbidden_origin`. The deploy gate's pinned EXECUTE set for poly_app (`infra/postgres/gate-check.sql`) gains `app.my_entity_members()`.

### @team-lead — 2026-11-30

Correction to my note above: the Origin refusal's code is 403 `cross_origin` (as built and as qa's tests assert), not `forbidden_origin`.

### @team-lead — 2026-11-30

PR opened: https://github.com/richmosko/polycarpic/pull/175. Verdict PASS @ 1a6ccd2f; awaiting CI.

### @team-lead — 2026-12-01

Validate passed (verdict PASS, security and architecture reviews PASS with re-checks); CI green on fe599cd0; merging via PR #175. Product code was judged at acca7c81; the four files changed after it are tests only (two component tests, the e2e spec's apostrophe, the layers override pin). Part 2 is POLY-174. Closing.
