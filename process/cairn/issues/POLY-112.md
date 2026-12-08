---
id: POLY-112
title: Co-owner approvals + founder
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: [POLY-90, POLY-91, POLY-93]
assignee: null
paths: [packages/tenancy/**, packages/db/migrations/**, apps/worker/**, apps/web/src/routes/**, apps/cli/**]
labels: [db, tenancy, security]
priority: null
pr: null
created: 2026-11-08
updated: 2026-12-07
---

On an entity with more than one owner, inviting a member or raising a role, removing or demoting a co-owner, and any cap-table edit take effect only once every other owner approves (P5b, R-19; ARCH §3.1b; SECURITY §4.2.2, A-20, A-22, C-28). Placed in POLY-1.0, not M1 as the PM drafted (lead ruling, 2026-11-08, per ARCH §11): the M1 database gate refuses these actions on multi-owner entities until this ships. POLY-70 carries the viewer experience.

## Acceptance criteria

- [ ] On a two-owner entity, an invite or role raise stays pending, no email is sent, and the invitee has no access until the other owner approves.
- [ ] One decline from any other owner ends the request; the requester sees who declined.
- [ ] A request unanswered for 14 days expires as declined, with a reminder to the approvers at day 7.
- [ ] A departing owner's approvals stop counting; a request then complete waits for the requester to confirm.
- [ ] Removing or demoting a co-owner needs every other owner, including the target, to vote.
- [ ] After a decline or expiry the founder can force the removal, with second-factor step-up and an audit event; every owner, the target included, is notified.
- [ ] The founder has no other extra power; the role leaves only by stepping down or transfer (founder-only, step-up, notified).
- [ ] Sole-owner entities behave as before; removing a viewer or manager and lowering one's own role are immediate.
- [ ] change_request / change_approval with the poly_govern definers apply_change (approvers recomputed, payload re-validated or declined as stale), withdraw_change, expire_changes (daily, poly_worker), force_change, transfer_founder.
- [ ] One open request per kind and target (a held raise counts); re-raise at most once per 7 days; the gate extends to equity_holder_label.
- [ ] polycarpic entity set-founder (operator, audited, notifies every owner).
- [ ] Tests: ARCH §3.1b Tests, request and force items, plus the integration items (no email before apply; 403 without step-up).

## Comments

### @team-lead — 2026-11-27

From POLY-90 (ruling `process/cairn/reviews/POLY-90/ruling.md` §F @ 80607cfa). Add `AND change_request_id IS NULL` to the 1 → 2 revocation's predicate (R6). `change_request_id` is written only by `app.apply_change`, at insert, by no login role, and set once in `app.invitation_set_once()`. Replace `entity_govern_lock`'s `WITH CHECK (false)` with `transfer_founder`'s narrow check. A revoke in the app is idempotent (set-once returns 42501 on a second revoke). From seceng-90's build review (`security-review.md` § Build review @ 3f353291): `entity_govern_lock_read` lets poly_govern definers read `id` and `self_user_id` on every entity, accepted because a row lock needs a SELECT policy; narrow it when `transfer_founder` lands.

### @team-lead — 2026-11-30

From POLY-91 (Principal, 2026-11-30, `process/DECISIONS.md`: a raise for a member with no multi-factor authentication is refused, not held). The approval-path half is built here: a `role_raise` request for an unenrolled member is refused at request and declined at apply, with a notice to raiser and member and one audit row. It is already ruled: `process/cairn/reviews/POLY-91/ruling.md` R2 and `seceng-conditions.md` A1–A5. Build to those; no second design.

### @team-lead — 2026-11-30

From POLY-91's architecture review (`process/cairn/reviews/POLY-91/arch-review.md` @ 940d0d01): the invitation seat path built in migration 0028 locks user, then entity; `apply_change` is ruled (POLY-91 ruling R2) to lock entity, then user. This issue's ruling must check the two orders against each other so they cannot deadlock.

### @team-lead — 2026-12-01

From POLY-134 (inventory.md row 174.3; POLY-174 security-review.md F1): `accept_offer` checks the offer row before the step-up stamp, the reverse of the ruled order. It leaks nothing (the rows it tells apart are the caller's own offers, which `my_offers` lists). This issue rewrites the accept path; put the stamp first, then the row, when it does. Not worth a migration alone.

### @team-lead — 2026-12-07

From POLY-166 (2026-12-07; `process/cairn/reviews/POLY-166/ruling.md` R10, decision 3 on POLY-166): a locked owner (no MFA after a reset) still counts as an owner and stays in the approver set, and cannot approve until they enrol. An approval waiting on them stalls. This issue decides what happens then (wait, expire and decline, or the founder's force path); SECURITY §4.2.2 states the fail-closed behaviour as built.
