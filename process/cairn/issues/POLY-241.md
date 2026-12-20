---
id: POLY-241
title: Review and Post: expand more than one level
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [ux]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/268
created: 2026-12-16
updated: 2026-12-20
---

Requested by the Principal, 2026-12-17: the account picker in Review and Post opens and closes only the top groups. More than one level of chevron expansion would be much easier to use, for example inside Non-deductible living expenses, which holds many accounts. "This might merit a UX redesign to support it."

Design first: ux-designer draws it before any build.

## Acceptance criteria
- [x] ux-designer's drawing is approved by the Principal: which levels open and close, what is open at first, and what the picker shows after a search, at desktop and phone width. — proved: the Principal approved the drawing 2026-12-20 (POLY-262 comment, layout B).
- [x] A parent account that holds accounts can be opened and closed, by pointer, touch and keyboard, with its state announced to a screen reader. — proved: keyboard in picker-tree.spec.ts "by keyboard alone" (aria-expanded, CI run 50667133176); pointer in chart-templates.spec.ts:288; touch in picker-tree.spec.ts "by touch at 390" (local run on da6a329d5 on the lead's grant, 4 of 4 green).
- [x] A parent that itself takes postings can still be chosen, separately from opening it. — proved: picker-tree.spec.ts "by touch at 390": the chevron opens Fiduciary fees without choosing it, and its name chooses it (local run on da6a329d5 on the lead's grant, 4 of 4 green); "by keyboard alone" (the chevron is its own button, the row is aria-selected).
- [x] The chosen account is visible when the picker opens, whatever level it is on. — proved: apps/web/tests/e2e/picker-tree.spec.ts "by keyboard alone": opened again, the deep row is selected, active and inside the list; picker-tree.test.ts "a value at depth 3 opens exactly its ancestors" (plant U10 red).
