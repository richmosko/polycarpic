---
id: POLY-198
title: Members list for every member
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: [tenancy, security]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/305
created: 2026-12-06
updated: 2026-12-28
---

Every seated member of an entity, viewers included, sees who the other members are: name and role. The Principal, 2026-12-06 (during POLY-191): knowing who is added to or removed from an entity is important information to each member, a different matter from the data-privacy limits on a viewer. Today owners and managers see every member and a viewer sees only their own row (POLY-129 criterion, `app.my_entity_members` in migration 0029, SECURITY §4.2.1 and C-15, ARCH §2.4); this issue reverses that for the list of names and roles only. On POLY-191's Posted tab a viewer sees "A manager" as the poster until this lands.

## Acceptance criteria

- [x] A viewer of an entity sees every seated member's display name and role on that entity, and nothing more (no address, sign-in method, MFA state, open invitations or offers). — tests/db/entities-api.test.ts: POLY-198: a viewer gets every seated member, name, role and founder mark, and no address; apps/web/tests/e2e/entities.spec.ts (viewer sees every row, no address in page data)
- [x] A non-member still gets 404; a member of one entity learns nothing of another entity's members. — tests/db/entity-members.test.ts: S3 (exact rows per entity, nothing of another); tests/db/entities-api.test.ts: non-member 404
- [x] The tests that assert "a viewer sees their own row only" are replaced, not deleted, and SECURITY §4.2.1, C-15 and ARCH §2.4 state the new rule. — tests/db/entity-members.test.ts, tests/db/entities-api.test.ts (rewritten in place); SECURITY 1.83.0 §4.2.1 and C-15, ARCH 1.77.0
- [x] For the ruling, with a recommendation for the Principal: whether every member is told when a member is added or removed (a notice), and whether a viewer sees who invited whom. — rulings recorded in the comments, 2026-12-28: notice yes, as POLY-303; who invited whom, no
- [x] The Posted tab's "posted by" shows the member's name to viewers once the list is open to them. — tests/db/posting-list.test.ts: POLY-198: a viewer reads the poster; also gl-routes, feed-hand-spans, correct-import-reads
- [x] seceng reviews the change before the ruling; the drawn Entities screen is updated by ux-designer first. — process/cairn/reviews/POLY-198/review.md (security reviewer, before the merge question); docs/DESIGN/styled-screens/entities-access.html drawn and shown first

## Comments

### @team-lead — 2026-12-28

Plan (work-issue, one session).

Premise checked against the tree: `app.my_entity_members()` (migration 0029) admits a row when it is the caller's own or the caller is a manager; `apps/web/src/lib/entities/copy.ts` holds the viewer note; five journal dialogs print "A manager" when the poster's name is not readable.

Criteria and their proof:
1. Viewer sees every seated member's name and role, nothing more: `tests/db/entity-members.test.ts` (the viewer case replaced; the column list asserted), the API schema test, an e2e look at the built card.
2. Non-member 404; no leak across entities: `tests/db/entity-members.test.ts` (two entities, one shared member) and the route test.
3. Old "own row only" tests replaced; SECURITY 4.2.1 and C-15, ARCH 2.4 state the new rule.
4. Two rulings for the Principal, each with a recommendation (asked one at a time, recorded here when given).
5. Posted tab shows the poster's name to a viewer: the posted-by reader and its test.
6. Security read before the merge question; the drawing first (done in this commit).

Files expected: a new migration `0069` replacing the function, `packages/tenancy/src/entities.ts`, `packages/posting/src/list.ts`, `packages/ledger/src/{gl-reads,custodial}.ts` where they read the poster, `apps/web/src/lib/entities/{MembersList.svelte,copy.ts}`, `apps/web/src/lib/api/registry.ts`, `tests/db/**`, `infra/postgres/gate-check.sql` if it pins the function body, SECURITY, ARCH, DESIGN.

Expected risk: high (migrations, tenancy). General reviewer and security reviewer; the Principal's word at the merge.

Decisions taken:
- Only the definer function changes; the `membership` table's own select policy stays as it is. Why: the criterion opens names and roles, and the function's columns are the whole of what one member learns of another.
- The founder mark stays visible to a viewer. Why: it is already one of the function's five columns and says nothing a role does not; shown to the Principal on the drawing.
- No row menu, invitation or offer of another member is shown to a viewer; a member still sees their own offer.

Estimate: 150 minutes, about $60.

### @team-lead — 2026-12-28

Ruling, the Principal, 2026-12-28: "A". Every member is told when a member is added or removed, built as its own issue (POLY-303), not in this pull request. Criterion 4, first half.

### @team-lead — 2026-12-28

Found while planning the red step: the nameless poster ("A manager") is not only on the Posted tab. Three readers return `{ kind: 'manager' }` to a viewer by rule D54: `packages/posting/src/list.ts` (Posted rows and trails), `packages/ledger/src/gl-reads.ts` (the General Ledger register and entry), `packages/ledger/src/custodial.ts` (who moved a feed start). Criterion 5 names the Posted tab only. Taken to the Principal as a scope question.

Red: `tests/db/entity-members.test.ts`, 3 failing of 25 (the viewer sees 1 row where 5 are wanted), on the tests that replace "a viewer gets their own row only". The table's own select policy is asserted unchanged for a viewer.

### @team-lead — 2026-12-28

Ruling, the Principal, 2026-12-28: "A" on the scope question. All three readers give a viewer the poster's name (or `former`): Posted, the General Ledger register and entry, and who moved a feed start. A viewer still gets no user id. This reverses D54's viewer branch.

### @team-lead — 2026-12-28

Ruling, the Principal, 2026-12-28: "A" on who invited whom. A viewer does not see it: invitations and offers stay owner-only, and a member still sees who made an offer to themselves. Criterion 4, second half. Nothing to build.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/305. Closes when it merges. Follow-ups from the reviews on POLY-304.
