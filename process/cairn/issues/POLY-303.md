---
id: POLY-303
title: Notice to every member on a seat change
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: [tenancy, security]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/306
created: 2026-12-28
updated: 2026-12-28
---


The Principal, 2026-12-28 (ruling on POLY-198, option A): every seated member of an entity is told when a member is added to it or removed from it, as a line in Notifications ("Ana Silva joined Family Trust as a viewer"). Built apart from POLY-198 so that change stays small. Today only owners get the joined notice.

## Acceptance criteria

- [x] When a member is seated on an entity, every other seated member of it, viewers included, gets one notice naming the member and the role. — tests/db/seat-change-notices.test.ts: "every other seated member, the viewer included, reads one notice with the name, the role and the entity"; apps/web/tests/e2e/entities.spec.ts: "POLY-303: a viewer opens Notifications and reads that a member joined". Narrowed by one: the user who made the change is not told (default, put to the Principal).
- [x] When a member is removed, every remaining seated member gets one notice naming them; the removed member's own notice says only that their access ended. — tests/db/seat-change-notices.test.ts: "each remaining member reads who was removed; the removed member reads only that access ended, with no name"
- [x] A notice carries the name and role and nothing else about the member; a member of another entity gets none. — tests/db/seat-change-notices.test.ts: "the stored rows carry the entity id, the user id and the role, and no name"; "a member of another entity reads none of it"
- [x] The notices are drawn on the Entities drawing before the build, and SECURITY states who is told. — docs/DESIGN/styled-screens/entities-access.html: state `notices-member` (commit 4f94951de, before the red tests); docs/SECURITY/index.html §4.2.1: row "Read the notices of a seat change on an entity"
- [x] When a member's role changes, every other seated member gets one notice naming the member and the new role (the Principal's ruling, 2026-12-28). — tests/db/seat-change-notices.test.ts: "a raise by an accepted offer: the other members read the new role"; "a lowering by an owner: the other members read it"

## Comments

### @team-lead — 2026-12-28

Plan (work-issue).

Premise checked: today a notice is written only to the inviting owner (`invitation.joined` in `app.accept_invitations` and the offer accept), and `app.my_notices()` returns rows only to an owner who is the inviter. Removal (`removeMember`, a DELETE under row-level security) and lowering write no notice.

Criteria and proofs:
1. Seated → every other seated member gets one notice with name and role: tests/db, a new seat-change notices file; the inviter keeps the one line they get today, not two.
2. Removed → every remaining member gets one; the removed member's own says only that access ended: same file.
3. Name and role only; nothing to a member of another entity; a locked seat reads none: same file, plus a planted fault per guard.
4. Drawn first on `docs/DESIGN/styled-screens/entities-access.html#notices-member`; SECURITY states who is told.

Shape: one definer trigger on `public.membership` (insert, delete) writes `member.joined`, `member.removed`, `member.access_ended` rows; `app.my_notices()` returns them with the name resolved at read time, never stored. Web: three lines of copy in `apps/web/src/lib/notifications/notices.ts`.

Files: a migration `0070`, `packages/tenancy/src/offers.ts`, `apps/web/src/lib/notifications/`, `apps/web/src/lib/api/schemas.ts`, tests, SECURITY, ARCH, DESIGN.
Risk forecast: high (migrations, tenancy). Two reviewers; the merge is the Principal's.
Decisions: no mail, in-app only (default: the ruling's wording); the founder's own first seat writes nothing (no one else to tell).
Open for the Principal: whether a role change is told as well.
Estimate: 150 minutes, about $60.

### @team-lead — 2026-12-28

Ruling, the Principal, 2026-12-28: "A". A role change is told to every member as well ("Jo Lee is now an owner of Family Trust."). One more notice kind on the same trigger; a fifth criterion in effect.

### @team-lead — 2026-12-28

Decisions taken in the build, each a default the Principal can reverse:
- The user who made a change gets no notice of it (the owner who removes a member is not told they did). The criteria say "every other / remaining member"; this narrows them by one. Put to the Principal with the merge question.
- A lowered or raised member gets no notice of their own change from this trigger.
- After the security reviewer's blocking finding (a removed member read the entity's live name without end): a removal's notices are read for thirty days; a joined or role-changed line only while the member it names holds a seat.
- A removed member whose account is locked reads "access ended" only once enrolled.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/306. Closes when it merges. Both reviewers clean at 7de075e75; open notes on POLY-305.
