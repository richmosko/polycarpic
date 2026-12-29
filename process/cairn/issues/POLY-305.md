---
id: POLY-305
title: Seat notices: open review notes
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/312
created: 2026-12-28
updated: 2026-12-29
---

Notes the two reviewers of POLY-303 (PR #306) left open. None is usable by an attacker today; each is a gap in a test, a second layer, or a statement in SECURITY.

## Acceptance criteria

- [x] The stored seat notices carry an entity id the table's read policy can test, or the direct read of `public.notification` is closed another way, so a locked or removed recipient reads no ids and roles from the table itself. — tests/db/seat-change-notices.test.ts: every seat row carries the entity in the column the read policy tests; a removed member reads only their own access-ended row, cannot mark an earlier row read, and reads nothing thirty days on
- [x] The reader checks that a removal line's subject held a seat on the entity, with a planted row about a stranger. — tests/db/seat-change-notices.test.ts: a planted removal about a user who never held a seat is not read, beside a real one that is
- [x] One test mixes invitation notices and seat notices past twenty; the Principal rules whether seat lines may push an owner's actionable notices out of the list. — tests/db/seat-change-notices.test.ts: three unread invitation lines under twenty-five newer seat lines are all still listed, last; ruled "A" on 2026-12-29 (unread invitation lines keep their place)
- [x] The direct DELETE and UPDATE path on `membership` is shown to lock the entity, or the trigger does: a seat and a removal committing together leave no member untold. — tests/db/seat-change-notices.test.ts: a second seat waits for the first to commit, and the first member is told of the second (the trigger takes the lock)
- [x] `app.my_notices()` is pinned in `tests/db/replaced-definers.test.ts` against its 0043 body. — tests/db/replaced-definers.test.ts: each condition is in the live body
- [x] SECURITY has a threat row and a control for the seat-change notices. — docs/SECURITY/index.html: T-121 and C-100 (and R-47); tests/db/seat-change-notices.test.ts is the control's test
- [x] The Principal rules whether a member whose role changed is told of it themselves. — ruled "A" on 2026-12-29 (told, with the old role); tests/db/seat-change-notices.test.ts: a lowering by an owner
- [x] The built line's icon matches the drawing. — apps/web/src/lib/notifications/notices.test.ts: is a tick for a join, an accepted offer and every seat line, and the info mark for the rest

## Comments

### @team-lead — 2026-12-29

Ruling by the Principal, 2026-12-29 ("A"): a member whose role changed is told of it themselves. The notice reads "Your role in <entity> changed from X to Y."

### @team-lead — 2026-12-29

Ruling by the Principal, 2026-12-29 ("A"): seat notices may not push an owner's invitation notices out of the list. Unread invitation lines always appear; seat lines fill the remaining places, newest first.

### @team-lead — 2026-12-29

Plan (work-issue, one session). Started on the Principal's two rulings of 2026-12-29, recorded above.

Premise checked against the tree: `0070` writes the seat rows with `entity_id` NULL, so `notification_select` (0043) tests only the recipient; `app.my_notices()` takes a removal's subject from the payload alone; one `LIMIT 20` covers both branches; `membership_10_gate_owner_changes` locks the entity for a direct UPDATE or DELETE by `poly_app`, but a seat written by `poly_govern` locks nothing, so the trigger has to; the panel picks the tick for `joined` and `offer_accepted` only, and the drawing (`docs/DESIGN/styled-screens/entities-access.html:2323`) has it on all four seat lines.

One migration, `0071`. Criteria and their tests (`tests/db/seat-change-notices.test.ts` unless named):
1. Stored rows carry `entity_id`; `notification_select` and `notification_update` hide a seat row from a locked recipient, from a recipient with no seat (the three lines about others), and after thirty days (a removal and the access-ended line). Existing rows are backfilled. Tests: direct reads of `public.notification` as `poly_app`, locked, removed, seated.
2. The reader shows a removal line or an access-ended line only when the audit trail holds `membership.removed` for that entity and user. Test: a planted row about a stranger beside a real one.
3. Ruling A: unread invitation lines are chosen first, seat lines fill the rest, and the list is still shown newest first. Test: three unread invitation lines under twenty-five newer seat lines.
4. The trigger takes a per-entity advisory lock before it reads the seats. Test: a seat held open in one session, a removal in another; the one who joined reads the removal.
5. `tests/db/replaced-definers.test.ts`: every condition of the 0043 body is in the live `app.my_notices()`, with its definer, search path, owner and grants.
6. SECURITY: a threat row and a control for the seat notices.
7. Ruling A: the member whose role changed gets their own row; the reader returns kind `own_role_changed` with the old role in a new `from_role` column; the line reads "Your role in <entity> changed from X to Y." Tests here and in `apps/web/src/lib/notifications/notices.test.ts`.
8. The icon is chosen in `notices.ts` (`noticeIcon`), a tick for every seat line; tested there.

Files: `packages/db/migrations/0071_*.sql` and its snapshot and journal, `packages/db/sql/definers.json`, `packages/tenancy/src/offers.ts`, `apps/web/src/lib/api/schemas.ts`, `openapi.json`, `apps/web/src/lib/notifications/{notices.ts,notices.test.ts,NotificationsPanel.svelte}`, the two test files above, the pins a new migration moves, `docs/SECURITY`, `docs/ARCH`, `docs/DESIGN`.
Expected risk: `high` (migrations, tenancy, `docs/SECURITY/`). Two reviewers on Fable, the second briefed from the security brief. The merge needs the Principal's word.

Decisions taken:
- `app.my_notices()` gains a column, so it is dropped and created again in the same transaction, with the same owner and grant. A running older web image selects by name and ignores the new column.
- The actor is still not told of a change they made themselves, so an owner who changes their own role gets no line.
- `poly_govern` gains SELECT on `audit_event (entity_id)` and a policy for `membership.removed` rows only; that is the proof a removal's subject held a seat. Stated in SECURITY.
- The advisory lock is per entity and held to the end of the transaction. Two sign-ups that each accept invitations to the same two entities in opposite order at the same instant can deadlock; Postgres ends one and it is retried. Stated in ARCH.
- A joined or role-changed row about a member who has since left stays readable in the table by a seated member (ids and a role, no name); the reader hides it. Stated in SECURITY.
- The box: a migration, applied by the deploy. No `install.sh`.

Estimate: 150 minutes, $45.

### @team-lead — 2026-12-29

Ruling by the Principal, 2026-12-29: "A". The question put: a notice that a member joined or changed role stays readable in the table, by the seated member it was written for, after the member it names has left (entity id, user id, role, no name). Options: A accept it as a recorded risk (recommended); B the removal trigger deletes those rows in this pull request; C the same in a follow-up issue. A is recorded as a risk row in SECURITY.

### @team-lead — 2026-12-29

PR opened: https://github.com/richmosko/polycarpic/pull/312. Closes when it merges.
