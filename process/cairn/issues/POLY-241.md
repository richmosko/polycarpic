---
id: POLY-241
title: Review and Post: expand more than one level
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [ux]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-18
---

Requested by the Principal, 2026-12-17: the account picker in Review and Post opens and closes only the top groups. More than one level of chevron expansion would be much easier to use, for example inside Non-deductible living expenses, which holds many accounts. "This might merit a UX redesign to support it."

Design first: ux-designer draws it before any build.

## Acceptance criteria
- [ ] ux-designer's drawing is approved by the Principal: which levels open and close, what is open at first, and what the picker shows after a search, at desktop and phone width.
- [ ] A parent account that holds accounts can be opened and closed, by pointer, touch and keyboard, with its state announced to a screen reader.
- [ ] A parent that itself takes postings can still be chosen, separately from opening it.
- [ ] The chosen account is visible when the picker opens, whatever level it is on.
