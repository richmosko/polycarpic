---
id: POLY-239
title: Chart of accounts: indent under top levels
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [bug, ux]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-18
---

Reported by the Principal, 2026-12-17: on General Ledger › Chart of accounts, the accounts directly under a top level (Assets and every other one) are not indented, while deeper levels are.

Cause: the indent is zero on purpose for an account directly under a root (`apps/web/src/lib/accounts/CategoriesView.svelte:71`, and `depthOf` in `apps/web/src/lib/accounts/view.ts`, where a direct child has depth 0). The DESIGN text for the category list changes with it.

## Acceptance criteria
- [ ] Every level under a top level is indented one step more than its parent, the first level included, at desktop and phone width.
- [ ] The number column keeps one left edge on every row.
- [ ] The drawings and the DESIGN text show the same indent.
