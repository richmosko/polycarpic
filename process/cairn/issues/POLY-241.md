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
- [x] ux-designer's drawing is approved by the Principal: which levels open and close, what is open at first, and what the picker shows after a search, at desktop and phone width. — proved: the Principal approved the drawing 2026-12-20 (POLY-262 comment, layout B).
- [ ] A parent account that holds accounts can be opened and closed, by pointer, touch and keyboard, with its state announced to a screen reader. — open: keyboard (apps/web/tests/e2e/picker-tree.spec.ts "by keyboard alone", aria-expanded) and pointer (chart-templates.spec.ts:288) are proved in CI; the touch test ("by touch at 390") is added but has not run in CI yet.
- [ ] A parent that itself takes postings can still be chosen, separately from opening it. — open: the chevron is its own button and the row is aria-selected ("by keyboard alone"); choosing the parent from its name is in "by touch at 390", which has not run in CI yet.
- [x] The chosen account is visible when the picker opens, whatever level it is on. — proved: apps/web/tests/e2e/picker-tree.spec.ts "by keyboard alone": opened again, the deep row is selected, active and inside the list; picker-tree.test.ts "a value at depth 3 opens exactly its ancestors" (plant U10 red).
