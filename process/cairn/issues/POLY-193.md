---
id: POLY-193
title: Link health and notifications
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: [POLY-64]
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-06
updated: 2026-12-14
---

When a provider link breaks (principal_invalid, token_expired, stale) or an import batch fails, the entity's people are told, and an audit event is written; it never fails silently. The avatar popover opens the notification list, with an unread badge on the avatar (ARCH §2.4). Email follows the user's notification preferences. This is the second half of SECURITY C-60 (POLY-64 carries the 0-rows half). Whether viewers see link-health notices is settled at this issue's ruling with seceng; the lead's default is owners and managers only. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [ ] A connection whose linking user loses membership or deletes their account flips to principal_invalid, writes an audit_event, and appears on the dashboard.
- [ ] token_expired, stale and a failed batch each produce one notification per recipient, written in the same transaction as the event.
- [ ] The avatar shows an unread count; opening the list marks items read; only read_at changes.
- [ ] Each notice tells the user the next step (re-link, or who can).
- [ ] A notification is visible only to its recipient within the entity.
- [ ] Email is sent only when the user's preference allows it.
- [ ] The popover and badge are designed first (ux-designer).

## Comments

### @team-lead — 2026-12-13

From POLY-220: a notice to every owner when a manager moves a custodial account's feed start, or ends a feed, was drawn (`#move-owners-told`) and left out of POLY-220 for want of a mail path. Consider it with this issue's notices.
