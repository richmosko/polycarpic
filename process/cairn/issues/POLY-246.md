---
id: POLY-246
title: Double-post guard and Void
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: null
labels: [ledger]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

From POLY-189 (POLY-211 ruling Q5), filed on its own by the Principal's cut list, 2026-12-17. Wanted before production.

A post that is retried after a lost answer can write the same hand entry twice. A request key, sent with each post, lets the server answer the retry with the first result. Void is a one-step way to reverse an entry that should not exist. The Void screen goes design-first.

## Acceptance criteria
- [ ] The same request key posted twice, in turn or at the same moment, writes one entry and answers both with it.
- [ ] The key is bound to the entity, the user and the content: a reuse with different content is refused.
- [ ] Every write route that posts an entry is covered, or its exception is ruled.
- [ ] Void is designed, then built: it reverses the entry, says who did it and when, and a viewer never sees the control.
