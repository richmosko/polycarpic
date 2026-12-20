---
id: POLY-260
title: Review and Post: one look for top levels in the picker
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [bug, ux]
priority: P3
pr: null
created: 2026-12-20
updated: 2026-12-20
---

Reported by the Principal, 2026-12-20, after POLY-243: in Transactions › Review and Post the account picker draws the five top levels three different ways. Assets and Liabilities are one greyed line with a Show button, Expenses is a caption set to the left, and the others are group headers with a chevron. The Principal asks for one look, suggests a chevron on every top level, and suggests leaving the account number out of the list because it crowds the small window (the number can show on the general ledger summary).

First reading, not checked on the screen: `apps/web/src/lib/accounts/CategoryPicker.svelte` draws three line kinds, `sect` (the balance-sheet line with Show, line 247), the Expenses caption (line 249) and `grp` headers; `entries()` in `apps/web/src/lib/accounts/picker.ts` builds them. The design goes first with POLY-240 and POLY-241, which change the same list.

## Acceptance criteria
- [ ] Every top level in the picker is drawn the same way and opens and closes the same way, by mouse and by keyboard, at desktop and phone width.
- [ ] The Principal approves the drawing before the build, with the account number in the list decided there (shown or left out).
- [ ] The chosen account's own row shows when the list opens, as it does now.
- [ ] Every screen that uses the same picker is checked.
