---
id: POLY-305
title: Seat notices: open review notes
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---

Notes the two reviewers of POLY-303 (PR #306) left open. None is usable by an attacker today; each is a gap in a test, a second layer, or a statement in SECURITY.

## Acceptance criteria

- [ ] The stored seat notices carry an entity id the table's read policy can test, or the direct read of `public.notification` is closed another way, so a locked or removed recipient reads no ids and roles from the table itself.
- [ ] The reader checks that a removal line's subject held a seat on the entity, with a planted row about a stranger.
- [ ] One test mixes invitation notices and seat notices past twenty; the Principal rules whether seat lines may push an owner's actionable notices out of the list.
- [ ] The direct DELETE and UPDATE path on `membership` is shown to lock the entity, or the trigger does: a seat and a removal committing together leave no member untold.
- [ ] `app.my_notices()` is pinned in `tests/db/replaced-definers.test.ts` against its 0043 body.
- [ ] SECURITY has a threat row and a control for the seat-change notices.
- [ ] The Principal rules whether a member whose role changed is told of it themselves.
- [ ] The built line's icon matches the drawing.
