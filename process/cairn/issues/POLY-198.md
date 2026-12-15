---
id: POLY-198
title: Members list for every member
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: [tenancy, security]
priority: P2
pr: null
created: 2026-12-06
updated: 2026-12-14
---

Every seated member of an entity, viewers included, sees who the other members are: name and role. The Principal, 2026-12-06 (during POLY-191): knowing who is added to or removed from an entity is important information to each member, a different matter from the data-privacy limits on a viewer. Today owners and managers see every member and a viewer sees only their own row (POLY-129 criterion, `app.my_entity_members` in migration 0029, SECURITY §4.2.1 and C-15, ARCH §2.4); this issue reverses that for the list of names and roles only. On POLY-191's Posted tab a viewer sees "A manager" as the poster until this lands.

## Acceptance criteria

- [ ] A viewer of an entity sees every seated member's display name and role on that entity, and nothing more (no address, sign-in method, MFA state, open invitations or offers).
- [ ] A non-member still gets 404; a member of one entity learns nothing of another entity's members.
- [ ] The tests that assert "a viewer sees their own row only" are replaced, not deleted, and SECURITY §4.2.1, C-15 and ARCH §2.4 state the new rule.
- [ ] For the ruling, with a recommendation for the Principal: whether every member is told when a member is added or removed (a notice), and whether a viewer sees who invited whom.
- [ ] The Posted tab's "posted by" shows the member's name to viewers once the list is open to them.
- [ ] seceng reviews the change before the ruling; the drawn Entities screen is updated by ux-designer first.
