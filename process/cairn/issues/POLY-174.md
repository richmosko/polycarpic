---
id: POLY-174
title: Offers: invite, accept, role changes
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, apps/auth/**, apps/worker/**, packages/**, tests/**, infra/**, docs/**, process/**, layers.json, eslint.config.js, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .github/workflows/**, .gitignore, scripts/layers/**, .gitleaksignore]
labels: [story, tenancy, security]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/176
created: 2026-11-30
updated: 2026-12-01
---

Part 2 of the Entities work, split from POLY-129 by the Principal on 2026-11-30: everything about offers. An owner invites an address to an entity or offers a seated member a higher role; the person sees the offer, accepts or declines, and is seated (after multi-factor authentication set-up if they have none). The design is drawn and reviewed once for both parts under POLY-129; this issue builds to it and starts straight after POLY-129 merges.

Sources, all under `process/cairn/reviews/POLY-129/`: `flow-proposal.md` (the approved flow), `design-conditions.md` (seceng's conditions and addenda), `inventory.md` (what exists). Decisions: `process/DECISIONS.md` 2026-11-30, "More access is always an offer the person accepts". The comments on POLY-129 from POLY-88, POLY-90, POLY-169 and POLY-91 about invitations apply here.

## Acceptance criteria

Restated from the approved flow and the ruling (`process/cairn/reviews/POLY-174/ruling.md`, built on `seceng-conditions.md`).

- [x] An owner of a one-owner entity invites an address as viewer, manager or owner from the Entities screen, after Confirm it's you; the answer is "Invitation sent to <address>" whether or not the address has an account, and an existing member's address answers "Already a member". The worker mints the link at send time and mails it with one link; no token is stored in clear anywhere. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 1 (build e81d1f31).
- [x] An owner offers a seated member a higher role (only roles above theirs; never their own row), after Confirm it's you; a new offer replaces the member's live one. The database refuses a same or lower role, a non-member and the owner's own row. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 2 (build e81d1f31).
- [x] The owner's members list shows each open row with its status (Sent, Accepted waiting for multi-factor authentication, Declined, Expired, Cancelled, Couldn't join) through an owner-only reader; managers and viewers see none and the API answers them 404. Withdraw, Resend, Re-invite and Offer again work as drawn, and a withdrawn or replaced link stops working at once. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 3 (build e81d1f31).
- [x] A new person follows the link, sees only "You've been invited to Polycarpic" and the two cards (the same for any token, with nothing read from the database), creates an account, and lands on the invitation page naming the entity, inviter and role; Accept opens multi-factor set-up and the person is seated when it finishes. Sign-up claims the invitation but never consents or seats; without Accept, enrolment seats nothing. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 4 (build e81d1f31).
- [x] A signed-in user accepts from the invitation page, the notice, the banner or their own row: with multi-factor authentication, Accept passes Confirm it's you (a check from the last 5 minutes counts) and seats or raises at once; without it, Accept records consent and set-up seats. An account whose address differs cannot accept, and every dead link (expired, withdrawn, replaced, cancelled, declined, used, wrong account, garbled) shows one text. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 5 (build e81d1f31).
- [x] A member's role goes up only by an offer the member accepts: an UPDATE by `poly_app` that raises a membership role is refused with 42501 `raise_needs_offer` (test shown red first); a seat or raise by `poly_govern` for an invitation accepted in the same transaction passes (seceng S2). Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 6 (build e81d1f31).
- [x] Lowering or removing a member withdraws every open offer to them on that entity, including one accepted and waiting for set-up, and the confirm and result say so. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 7 (build e81d1f31).
- [x] Decline needs the signed-in invited account and no Confirm it's you; it is final and notifies the owner once. Expiry is 7 days for an unconsented row; a consented row waiting for set-up does not expire. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 8 (build e81d1f31).
- [x] The caps hold with the designed messages: 10 sends a day per sender and 20 live rows per entity ("You've sent as many invitations as you can for now. Try again tomorrow."); 3 mails a day per address and 50 a day per instance (the send answers as usual and mails nothing); 5 new accounts per inviter, checked at sign-up, with Sign up's cap note and *Couldn't join* on the owner's row. Send, Accept, Decline and the link lookup are rate-limited with "Too many attempts. Wait a minute and try again." Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 9 (build e81d1f31).
- [x] On an entity with two or more owners, Invite member and Offer role show as unavailable with the drawn reason; accepting an owner offer cancels the sender's other open rows. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 10 (build e81d1f31).
- [x] A provider-only account sent to sign in again from Confirm it's you returns to the page it came from (Entities, the invitation, or multi-factor set-up), by a fixed list of keys; anything else lands on `/`. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 11 (build e81d1f31).
- [x] Every new /api/v1 route is in the registry and `openapi.json` regenerates; the criteria above are the ruling's R5. Evidence: `process/cairn/reviews/POLY-174/verdict.md`, criterion 12 (build e81d1f31).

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

### @team-lead — 2026-12-01

On seceng's ruling review (`reviews/POLY-174/seceng-ruling-review.md` @ 485a1617): O1–O6 go to the architect's one amendment; the lead adds nothing. NOT decided, held for the Principal before the merge: the residual under O2 (an address flooded to its 3-a-day mail cap from throwaway entities makes a real first invitation that day show Sent while nothing is mailed). It is a risk acceptance and stays the Principal's; it does not block the build.

### @team-lead — 2026-12-01

Lead decision on the send return (ruling A2 @ bf23f4ff, wording.md §5 @ 746696be). Decided: after "sign in again" from a send action the owner lands on /entities and sees one status line, "You're signed in again. Nothing has been sent yet." The line is shown when a valid return item with key `entities` and no action was read; it needs nothing stored beyond A2's key, user id and time, so A2's stored item is unchanged and this is not a third addendum. No dialog reopens and nothing typed is kept. Passed over: no line at all (the owner lands on Entities with no sign of what happened to their send).

### @architect — 2026-12-01

Architect on backend-174's gap-fills at 4f861e3a (read in 0031, not run). Accepted as the ruling's intent, nothing to amend: (1) issue_operator_invitation sets revoked_reason 'replaced', and owner_transition skips declined rows (both forced by the new CHECKs); (2) app.issue_row as a SECURITY INVOKER helper with EXECUTE for its owner only, and arm_invitation returning boolean, refusing after mail_sent with 42501 invitation_mail_sent (worker-only, so not in R2's table); (3) accept_offer takes the caller's user row FOR SHARE before the entity lock, the same user-then-entity order as enrolment, so a consent cannot race the enrolment that would seat it; (4) invitation_live adds declined_at only: it serves sign-up, where a consented row is already claimed; (5) a provider-callback cap refusal lands on /sign-up?error=cap, a display hint. (6) own_person_exempt is left unchanged: counting declined and expired-unconsented rows on one's own Person fails closed (MFA stays required). The verdict lists it as debt, not a defect. Two points for the build: claimInvitation maps 53400 by SQLSTATE alone, so match the message new_account_cap too (R2: SQLSTATE and message); and the auth service's call to noteNewAccountCap after a refused sign-up (O4, R4) is not on origin at 4f861e3a. issue_row locks the sender's user row after the entity, and accept_offer locks user then entity; there is no cycle, because an owner is never offered a role on their own entity (unmeasured; the verdict checks it).

### @architect — 2026-12-01

Architect on frontend-174's judgement calls @ 3b04d072 (items 2, 3, 5, 6, 7, 8, 10; item 1 is the lead's, 4 was answered earlier, 9 is qa's).
2. Accepted. An owner with no multi-factor authentication who presses Invite member, Offer a role or a send again gets the set-up dialog, as Part 1 does for Create. When set-up finishes, the dialog it came from reopens with nothing sent. The next press sends, and the definer checks it as usual (first enrolment stamps the session).
3. Accepted. In-app Accept from the row, banner or Notifications opens /invitation/<id> and presses Accept there, held in memory in this tab only, so accepting is built in one place. A reload or a link carries nothing. The server's step_up_required still opens Confirm it's you. An owner offer only opens the page. seceng-174 has this to object to.
5. Change. A couldn't-join notice carries no Re-invite and runs nothing on arrival. It links to Entities only, where the row's own Re-invite is pressed (as for declined notices, and A2: nothing acts on arrival).
6. Accepted. The already-joined name comes from the viewer's own entity list, and the dead-link text shows when it is absent.
7. Accepted. A non-null currentRole marks an offer. An invitation that predates a seat reads as an offer, which matches what accepting it does.
8. user.name is NOT NULL (0000), and every owner row has an inviter, so inviterName is never null. Backend types it as string. It can be empty after the control strip: then the screens show "Someone", the wording.md §6 fallback.
10. Change, backend builds it. A provider-callback refusal at the new-account cap lands on /sign-up?error=cap, a display hint read by signUpNotice, and Sign up shows the drawn cap note. The auth service runs noteNewAccountCap on that path too (O4), in its own transaction.

### @architect — 2026-12-01

seceng's condition on item 3 (no objection to items 2, 5–8 and 10), for the build: the held press is one in-memory value, the invitation id only. It is used once and cleared on use or on any other navigation. It fires only when the loaded row has the same id and is not an owner offer; otherwise it is dropped, and the page waits for a press. A crafted link, a reload, or a back or forward navigation fires nothing. Test (qa): opening /invitation/<id> directly sends no POST until Accept is pressed. Item 2 fails safe: a first enrolment that leaves no stamp gets step_up_required, and Confirm it's you opens.

### @team-lead — 2026-12-01

Lead decision on qa's gate blocker E1 (a password sign-up can never set up multi-factor authentication; `reviews/POLY-174/seceng-ruling-review.md` § E1 @ 5499d59a). Decided for the build: seceng's form exactly. `/second-step/send-code` drops the `emailVerified` precondition and nothing else changes; `email_verified` is NOT set by a passed first code (the architect's option (a) proposed setting it; not taken). The architect records E1 in the ruling as a gate-found product fault, authorised here past the addenda limit. Tests-first: qa's offers.spec walk is the red.
NOT decided, with the Principal before the merge: the rewording of SECURITY §4.1's "only the current, verified address" (approved text), and the alternative of an email-verification step at password sign-up. The build proceeds on E1 meanwhile; the merge waits for the Principal's answer.

### @team-lead — 2026-12-01

The Principal decided both held items (2026-12-01; DECISIONS, two entries of that date): (1) option A, the set-up code goes to the account's own address whether or not it is marked verified, as built in E1; (2) the mail-cap residual (per address and per instance) is accepted and recorded in SECURITY. Nothing is held for the Principal now. Follow-ups filed at the close: mark the address verified at first set-up (own security review); remove the dead `email_not_verified` branch and the unreachable role-offer-without-MFA code.

### @team-lead — 2026-12-01

PR opened: https://github.com/richmosko/polycarpic/pull/176. The lead's read-only look at staging (2026-12-01 19:54Z, the Principal's key and go-ahead): GREEN at adb01c3, 30 migrations, 1 user, 1 entity, 1 membership, 2 bootstrap invitations (one accepted, one revoked, none both, token_hash set). No test ran 0031's back-fill over existing rows, so qa added `tests/db/migration-0031.test.ts` (staging's shape and two harder cases; passes; shown red). ux's built-against-drawn table is placed at `reviews/POLY-174/design-review.md` (no must-fix left).

### @team-lead — 2026-12-01

Validate passed; merging via PR #176. Closing. qa's gate green at 71094e94 and the migration test at 23228c7f; PR run 46732381996 on 23228c7f passed 10 of 10 jobs in 15m03s; seceng's pass is unconditional (`security-review.md`, "Conditions discharged"); architect's verdict passes; no must-fix left in `design-review.md`.
