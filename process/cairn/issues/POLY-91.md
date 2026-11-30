---
id: POLY-91
title: Role raise without MFA
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: backend-lead
paths: [packages/db/**, packages/tenancy/**, infra/postgres/**, tests/db/**, tests/ci/**, infra/ci/changes.mjs, docs/**, process/**]
labels: [db, tenancy, security]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/174
created: 2026-11-08
updated: 2026-11-30
---

A raise to manager or owner for a member with no multi-factor authentication is refused, cleanly, on both paths; nothing is parked. Since POLY-169 nobody is seated on a shared entity without it, so the only such member is one whose methods an operator has just reset. The two invitation defects left by POLY-89 are fixed here too. (Rescoped by the Principal on 2026-11-30, `process/DECISIONS.md`; the park-and-promote design in the comments below is superseded.)

## Acceptance criteria

- [x] Direct path: any raise of an unenrolled member into manager or owner, a manager's raise to owner included, is refused with 42501 `second_step_required`; the membership row is unchanged and no audit or notification row claims a raise. — proven by `tests/db/role-raise-refusal.test.ts` (T1, T2, T3, T4, T10c, D4)
- [ ] Approval path: a `role_raise` change request whose member is unenrolled when it would apply is declined, not applied and not left pending; the raiser and the member each get one notification; one audit row records it. — deferred to POLY-112: `change_request` and `apply_change` are not built; the rule is ruled here (ruling R2, seceng A1–A5) for POLY-112 to build
- [x] An existing member who claims an invitation to a higher role gets that role or the claim is refused; the invitation is never marked accepted without its effect (POLY-89 N4). — proven by `tests/db/role-raise-refusal.test.ts` (T5, T6, T6b, T6c, T7)
- [x] The broad seating policies are replaced by narrow ones (ruling R4, R5; seceng P1–P3): a seat or a raise by claim is admitted only for an invitation accepted in the same transaction for that entity, user and role, and the creator's seat only for the founder of an entity with no members (POLY-89 architect finding 3). — proven by `tests/db/role-raise-refusal.test.ts` (T8/T8+, T9/T9+, T10, T10b, T11, AD(a), AD(c), AD(e))
- [x] No `pending_*` column, `app.hold_unenrolled_role()` or `app.promote_held_roles()` exists, and ARCH §3.1c, SECURITY A-25 and DESIGN's waiting flow describe the refusal, not a held raise. — proven by `tests/db/role-raise-refusal.test.ts` (T11) and a phrase search of the three documents at 94e1bfb2 (`reviews/POLY-91/verdict.md`)
- [x] Tests assert SQLSTATE and message for each refusal and carry a positive case for each guard (an enrolled member's raise applies; a matching claimed invitation seats). — proven by `tests/db/role-raise-refusal.test.ts` (every refusal in the file asserts code and message; T3, T4, T8+, T9+, T10b+, AD(e)+)

## Comments

### @team-lead — 2026-11-16

From the POLY-89 loop (merged 2026-11-17, PR #131), both in migration `0013_second_step_guards`. (1) `seat_claimed_invitations` inserts `ON CONFLICT DO NOTHING` and then sets `accepted_at` either way (lines 314-315), so an invitee who already holds a viewer seat is marked accepted without the raise. Refuse the claim or apply it as a raise (seceng build review N4). (2) The `membership_seat_claimed` policy (line 20) lets any poly_govern definer insert a manager or owner row for the marker's user on any entity; only `seat_claimed_invitations` uses it. Narrow it to a claimed, unaccepted invitation for that entity, user and role (architect verdict, finding 3).

### @team-lead — 2026-11-19

From the POLY-150 loop (Principal, 2026-11-19; `process/DECISIONS.md`; ruling Addendum 3, Part 2 option (c)). **A per-entity second-step lock, enforced in the database.** A user who must have a second step and has none can view and manage their own Person; shared entities where they are owner or manager are greyed out until they set one up. Design it together with this issue's held role, as one mechanism.
- `app.has_role()` and `app.visible_entities()` answer only for the own-Person exemption while the user is held; `app.enter_session` computes the held flag once and writes it on the marker. Web then drops the all-pages redirect (POLY-89 R5) and greys the rest.
- The permission matrix gains a held actor across every tenant table; a held user's writes to their own Person pass.
- Decide with seceng: a locked entity shows its name or only a count; a reset sole owner leaves the entity with no effective owner until they enrol; a shared own Person leaves nothing usable.
- Needs its own ruling and seceng review; land before POLY-110 and POLY-144 make shared entities common. Guessed at $45 to $80 and 2.5 to 4 hours. DESIGN's sketch of the greyed state is in the POLY-150 record.

### @team-lead — 2026-11-20

From POLY-150: the designer's description of a greyed-out shared entity, for when the per-entity lock is built here (Principal, 2026-11-19: `process/DECISIONS.md`). Not drawn. It is a presentation only; the database or the loaders enforce it.


Applies to a user who holds owner or manager on a shared entity but has no second step. Their own unshared Person works normally.

## Entity selector (topbar dropdown)
- Their own Person sits at the top, enabled and selectable.
- Each shared entity is still listed, so the user can see what they belong to, but is disabled: `aria-disabled="true"`, muted ink (`--muted-foreground`), not focusable as a choice. A `lock` icon sits in place of the avatar cluster, and a small outline badge reads `Needs second step`. Colour never carries the state alone.
- One row is pinned at the foot of the list: "Set up a second step to open shared entities", plus **Set up second step**, which opens the set-up dialog.
- Picking a disabled row does nothing. Keyboard users hear it read as "The Moskos, Household, unavailable, needs a second step".

## Entities page
- The roll-up map: shared entities are drawn with a dashed outline and no fill, labelled with the name and a `lock`. They are not clickable. The user's Person is drawn as usual.
- The entity cards: each shared entity's card collapses to its header only (name, type badge, the user's role badge, then outline `Needs second step`). The body (members, cap table, Includes/Included in) is not rendered. In its place is one line, "Set up a second step to open The Moskos.", with **Set up second step**.
- The second-step message at the top of the page (already drawn) changes its words to "You own or manage shared entities. Set up a second step to open them."

## Elsewhere
- Dashboard, Transactions and other pages work on the Person only. Entity-scoped pages can be reached only through the selector, which offers no shared entity.
- A deep link to a shared entity's page shows an empty state in the shell: "This entity opens once you set up a second step.", with **Set up second step**. It never shows a redirect page or a blank one.

## Design notes
- Hiding shared entities entirely would make the user think they had lost access. Greying them keeps them visible and explains the reason in one place.
- This is a presentation only. Whatever enforces it (web loaders or the database) is architect-150's and seceng-150's call. The greyed state should never be the only barrier.

### @team-lead — 2026-11-20

seceng-150's assessment of the per-entity gate from the POLY-150 loop is at `process/cairn/reviews/POLY-91/seceng-per-entity-gate.md`. Option (a), the single redirect, was built in POLY-150. Option (c), `app.has_role` refusing manager and owner rights on a shared entity while the user has no second step, is the work for this issue (guessed $60 to $80). Never (b), per-loader checks, on its own.

### @team-lead — 2026-11-24

**Scope cut by the Principal, 2026-11-25** (`process/DECISIONS.md`): this issue builds the held raise and the two 0013 fixes (N4 and the narrowed policy), which are POLY-M1's definition of done. The per-entity second-step lock placed here on 2026-11-19 is built in its own POLY-M2 issue, blocked by this one and blocking POLY-110 and POLY-144. **The ruling for this issue still designs both as one mechanism,** as the Principal asked, so the lock's issue builds to it with no second design. The comments above about the lock and its greyed-out state are that issue's sources. Preferred before POLY-129 (N4: an invited viewer is otherwise marked accepted without the raise).

### @team-lead — 2026-11-27

From POLY-90 (ruling `process/cairn/reviews/POLY-90/ruling.md` §F @ 80607cfa). Extend `app.owner_transition()` to cancel direct-path held raises under the same lock. `promote_held_roles` locks the entity before counting owners. A held owner raise does not revoke; its promotion does.

### @team-lead — 2026-11-29

From POLY-169 (architect-169, 2026-11-30): ARCH describes `app.hold_unenrolled_role()`, but no migration creates it; the held raise is this issue and is not built. The architect's ruling for POLY-169 first named that function by mistake (corrected at c3542e87). When this issue is ruled, check ARCH's wording against what exists, so the doc does not read as built.

### @team-lead — 2026-11-30

Feature started. Branch: `feature/poly-91-role-raise-without-mfa`. Rescoped by the Principal today (option 1: refuse, do not hold); description and criteria rewritten, the comments above about the held raise and the lock are history. Sub-issues POLY-91a to POLY-91f.

### @team-lead — 2026-11-30

Plan gate: seceng conditions @ b537231c (19), ruling @ da3492b3 (R1–R5, migration `0028_role_raise_refusal.sql`), no disagreement. Criteria 1 and 4 reworded to the ruling. Criterion 2 is deferred to POLY-112: the approval path is not built, which the lead had assumed it was; the rule itself (decline at apply, refuse at request) is ruled here. N4 is applied as a raise, never lowering, enrolled only (seceng and architect agree). The ruling also closes a gap in 0027: an unenrolled manager could be raised to owner.

### @team-lead — 2026-11-30

PR opened: https://github.com/richmosko/polycarpic/pull/174. Verdict pass @ a9cc31d1 (verified code at fc97d2c4), security review approved @ ecde0764, architecture review @ 940d0d01. A dispatched CI run on aa9acdf5 failed one db test (enter-session-slide I3, a journal fixture); fixed in the test at fc97d2c4. Awaiting the PR's CI.

### @team-lead — 2026-11-30

PR #174 CI green on 8718c8c6 (first full run since the I3 test fix). Teammates shut down, nine worktrees removed clean. Validate passed; merging via PR #174. Closing. Criterion 2 stays open by design, deferred to POLY-112 (ruled: ruling R2, seceng A1–A5); lock order to check there (arch-review). Follow-ups: POLY-129 (refused-raise message), POLY-115 (deletion for a reset member), POLY-143 (journal fixtures), POLY-134 (scanner forms beyond AD7, e.g. dynamic EXECUTE).
