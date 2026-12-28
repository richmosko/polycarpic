---
id: POLY-303
title: Notice to every member on a seat change
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: ['tenancy', 'security']
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---


The Principal, 2026-12-28 (ruling on POLY-198, option A): every seated member of an entity is told when a member is added to it or removed from it, as a line in Notifications ("Ana Silva joined Family Trust as a viewer"). Built apart from POLY-198 so that change stays small. Today only owners get the joined notice.

## Acceptance criteria

- [ ] When a member is seated on an entity, every other seated member of it, viewers included, gets one notice naming the member and the role.
- [ ] When a member is removed, every remaining seated member gets one notice naming them; the removed member's own notice says only that their access ended.
- [ ] A notice carries the name and role and nothing else about the member; a member of another entity gets none.
- [ ] The notices are drawn on the Entities drawing before the build, and SECURITY states who is told.
