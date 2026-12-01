---
id: POLY-176
title: Leave an entity
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: product-manager
labels: [story, tenancy]
priority: P3
pr: null
created: 2026-12-01
updated: 2026-12-01
---

A member has no way to lower their own role or give up their seat on an entity; SECURITY's permission table lists the action and the API refuses a change to your own row (POLY-129, kept in POLY-174). Not built in POLY-174 by the lead's decision at its start: it is not drawn and needs its own rules.

## Acceptance criteria

- [ ] The rules are written first: the last owner, the founder, a user's own Person, and what happens to open offers to the person leaving.
- [ ] ux draws the control and its confirmation before the build (design-first).
- [ ] A member lowers their own role or leaves, with the refusals the rules name, each asserted by code and message.
