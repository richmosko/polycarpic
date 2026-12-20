---
id: POLY-239
title: Chart of accounts: indent under top levels
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [bug, ux]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/268
created: 2026-12-16
updated: 2026-12-20
---

Reported by the Principal, 2026-12-17: on General Ledger › Chart of accounts, the accounts directly under a top level (Assets and every other one) are not indented, while deeper levels are.

Cause: the indent is zero on purpose for an account directly under a root (`apps/web/src/lib/accounts/CategoriesView.svelte:71`, and `depthOf` in `apps/web/src/lib/accounts/view.ts`, where a direct child has depth 0). The DESIGN text for the category list changes with it.

## Acceptance criteria
- [x] Every level under a top level is indented one step more than its parent, the first level included, at desktop and phone width. — proved: view.test.ts "a top level has no indent; the first level under it one step" (42 and 12px; plant U6 red); CI run 50665214784 green.
- [x] The number column keeps one left edge on every row. — proved: five-top-levels.spec.ts "POLY-239 at 1280/390 … every number keeps one left edge" (local run on da6a329d5 on the lead's grant, 4 of 4 green).
- [x] The drawings and the DESIGN text show the same indent. — proved: design-check.md (ux-designer, chart-owner, chart-viewer and template-preview matched at 1280 and 390).
