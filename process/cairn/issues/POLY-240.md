---
id: POLY-240
title: Review and Post: indent in the account picker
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

Reported by the Principal, 2026-12-17: in Transactions › Review and Post, levels under the top level are not indented at all.

First reading, not checked on the screen: the grouped picker gives an account directly under a group depth 0 and indents by depth (`apps/web/src/lib/accounts/picker.ts:53`, `CategoryPicker.svelte`), so the first level is flat by construction. Deeper levels should indent by that code; the Principal sees none, so check which list is meant and whether its items carry a depth at all (an item with none falls back to 0).

## Acceptance criteria
- [x] Each level in the picker is indented one step more than its parent, the first level under a group included, at desktop and phone width. — proved: apps/web/tests/e2e/picker-tree.spec.ts "by keyboard alone … one 24px/16px step a level" (desktop and phone), green in CI run 50665214784.
- [x] Every screen that uses the same picker is checked, and the steps match the Chart of accounts. — proved (lead ruling 2026-12-20: one step per level in both, the first level included; the pixel values follow the approved drawing): picker 24/16px in picker-tree.spec.ts "by keyboard alone … one 24px/16px step a level" and picker-tree.test.ts "one indent step (K2)"; chart 42/12px in view.test.ts "a top level has no indent; the first level under it one step" (plant U6 red); every picker screen in design-check.md at 1280 and 390.
- [x] A search result, which lists accounts without their tree, still shows the path under the name. — proved: apps/web/tests/e2e/picker-tree.spec.ts "search: one flat list with the path from the group by name"; picker-tree.test.ts "a match’s path runs from its group by name".

## Comments

### @team-lead — 2026-12-20

Lead ruling, 2026-12-20 (POLY-262): criterion 2 is met as one step per level in both lists, first level included. The pixel values differ by the drawing the Principal approved: the picker steps 24px on a desktop and 16px on a phone, the chart 42px and 12px. Told to the Principal the same turn.
