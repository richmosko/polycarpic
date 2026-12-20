---
id: POLY-260
title: Review and Post: one look for top levels in the picker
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

Reported by the Principal, 2026-12-20, after POLY-243: in Transactions › Review and Post the account picker draws the five top levels three different ways. Assets and Liabilities are one greyed line with a Show button, Expenses is a caption set to the left, and the others are group headers with a chevron. The Principal asks for one look, suggests a chevron on every top level, and suggests leaving the account number out of the list because it crowds the small window (the number can show on the general ledger summary).

First reading, not checked on the screen: `apps/web/src/lib/accounts/CategoryPicker.svelte` draws three line kinds, `sect` (the balance-sheet line with Show, line 247), the Expenses caption (line 249) and `grp` headers; `entries()` in `apps/web/src/lib/accounts/picker.ts` builds them. The design goes first with POLY-240 and POLY-241, which change the same list.

## Acceptance criteria
- [x] Every top level in the picker is drawn the same way and opens and closes the same way, by mouse and by keyboard, at desktop and phone width. — proved: apps/web/tests/e2e/picker-tree.spec.ts "the five top levels drawn alike, closed, names only" at desktop and phone, and "by keyboard alone"; picker-tree.test.ts K3 and K15 cases.
- [x] The Principal approves the drawing before the build, with the account number in the list decided there (shown or left out). — proved: the Principal approved the drawing 2026-12-20 (layout B: no number).
- [x] The chosen account's own row shows when the list opens, as it does now. — proved: apps/web/tests/e2e/picker-tree.spec.ts "by keyboard alone" (opened again, the chosen row shows).
- [x] Every screen that uses the same picker is checked. — proved: design-check.md, every picker screen at 1280 and 390 (review, bank, move, add-under, correct, ungroup, combine, quick category, journal entry).
