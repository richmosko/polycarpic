---
id: POLY-240
title: Review and Post: indent in the account picker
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

Reported by the Principal, 2026-12-17: in Transactions › Review and Post, levels under the top level are not indented at all.

First reading, not checked on the screen: the grouped picker gives an account directly under a group depth 0 and indents by depth (`apps/web/src/lib/accounts/picker.ts:53`, `CategoryPicker.svelte`), so the first level is flat by construction. Deeper levels should indent by that code; the Principal sees none, so check which list is meant and whether its items carry a depth at all (an item with none falls back to 0).

## Acceptance criteria
- [ ] Each level in the picker is indented one step more than its parent, the first level under a group included, at desktop and phone width.
- [ ] Every screen that uses the same picker is checked, and the steps match the Chart of accounts.
- [ ] A search result, which lists accounts without their tree, still shows the path under the name.
