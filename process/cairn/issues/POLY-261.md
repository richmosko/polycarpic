---
id: POLY-261
title: Review and Post: long account names cut short, not wrapped
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [bug, ux]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/268
created: 2026-12-20
updated: 2026-12-20
---

Reported by the Principal, 2026-12-20: in the Review and Post account picker a long account name wraps badly in the open list. Their example is 4250 Section 1256 contracts. The closed field already cuts the name short with an ellipsis; the open list does not.

First reading, not checked on the screen: the closed field uses `truncate` (`apps/web/src/lib/accounts/CategoryPicker.svelte:216`); the option row's name span (line 264) has no truncation, so it wraps beside the fixed-width number column. The full name must stay reachable (title text or the path line) when it is cut.

## Acceptance criteria
- [x] A name too long for its row in the open list is cut with an ellipsis on one line, at desktop and phone width, at every indent depth. — proved: apps/web/tests/e2e/picker-tree.spec.ts "every name is one line cut with an ellipsis" at 1280 and 390, with three levels open; category-picker.ssr.test.ts for the closed field.
- [x] The full name is still available to a pointer and to a screen reader. — proved: apps/web/tests/e2e/picker-tree.spec.ts (title = full name; accessible name = full name); category-picker.ssr.test.ts (closed field title).
- [x] Every screen that uses the same picker is checked. — proved: design-check.md, every picker screen at 1280 and 390.
