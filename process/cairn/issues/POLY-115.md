---
id: POLY-115
title: Account deletion in-flow
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: [POLY-114, POLY-112]
assignee: null
paths: [packages/tenancy/**, packages/auth/**, apps/web/src/routes/**]
labels: [auth, tenancy, security]
priority: null
pr: null
created: 2026-11-08
updated: 2026-12-06
---

On a request to delete their account, the user sees every entity where they are sole owner and chooses per entity: transfer to a named existing member, purge, or abort the whole deletion (PRD §5; ARCH §3.4a; SECURITY §4.6, C-52, A-30). Choices come first, effects last. A founder of a multi-owner entity names a successor. Placed in POLY-1.0 (PM recommendation, adopted).

## Acceptance criteria

- [ ] Deletion lists each solely owned entity and requires a choice for each; transfer is never preselected.
- [ ] Aborting before the final confirmation leaves the account and every entity unchanged.
- [ ] Transfer targets only an existing member with a second step and reports who becomes owner and founder; members without one show as needing a second step.
- [ ] Leaving a shared entity notifies the remaining members and blocks nothing.
- [ ] A founder of a multi-owner entity cannot delete without naming a successor owner.
- [ ] An account with no second step deletes with the password plus the email confirmation; that stamp authorises only this run.
- [ ] The plan is held server-side and bound to its session; a failed revocation stops the run with per-entity status.
- [ ] The tombstone transaction re-checks no sole-owned entity and no multi-owner founder, removes credentials, sessions and memberships, marks connections principal_invalid, and re-evaluates pending requests.
- [ ] Tests: SECURITY §4.6 deletion-flow negatives and the unenrolled-deletion items.

## Comments

### @team-lead — 2026-11-16

From the POLY-89 loop (merged 2026-11-17, PR #131): `app.reset_second_step` must refuse a tombstoned user once deletion exists (seceng C-f; build review N3 in `process/cairn/reviews/POLY-89/build-review.md`).

### @team-lead — 2026-11-27

From POLY-90 (ruling `process/cairn/reviews/POLY-90/ruling.md` §F @ 80607cfa). The founder invariant (R2) and the own-Person rule (R4) refuse the tombstone's membership removal. The explicit early refusal while the user founds a multi-owner entity belongs here (`process/DECISIONS.md`, 2026-11-27, L3). Any account-deletion exemption is ruled with seceng.

### @team-lead — 2026-11-30

From POLY-91 (seceng-91, 2026-11-30; SECURITY 1.28.1 §4.6 @ d2282137). The deletion flow does not cover a member whose multi-factor authentication an operator has reset and who still holds manager or owner on a shared entity: the gate keeps them on the set-up page, so they cannot reach deletion, and §4.6 does not say how their shared roles are transferred or purged without enrolling. Decide it in this issue's ruling.

### @team-lead — 2026-12-06

Carried from POLY-64 (seceng's ruling review, RC9, `process/cairn/reviews/POLY-64/security-review.md` @ 6f33fd86). When this issue adds the deletion stamp on `public.user` and the account-deletion route:
- (a) `app.job_targets` gains the stamp term: a stamped user resolves no principal. Its own case is a stamped user whose membership is still present.
- (b) The tombstone transaction removes the user's memberships in the same transaction as the stamp. Re-run POLY-64's C-60 test (a job whose linker has lost membership writes 0 rows) through the real deletion route, and add the case that deleting an account which holds a provider link succeeds and leaves the connection in place (`provider_connection.linked_by_user_id` is ON DELETE NO ACTION).
