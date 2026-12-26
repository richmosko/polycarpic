---
id: POLY-289
title: Chart drawings and phone number column
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: P3
pr: null
created: 2026-12-26
updated: 2026-12-26
---


Two items carried from POLY-263 that need the designer's eye, not a code fix alone.

The drawings `docs/DESIGN/styled-screens/chart-templates.html` and `account-move.html` still show the picker as it was before the tree (POLY-262); only `account-picker.html` shows the tree. And POLY-263 asked for one width for the chart's number column on a phone, with no record of which chart or row showed the fault: on the built screen at 390px a chart with deep numbers puts each number on its own line at one left edge, and an ordinary chart gives the number a fixed 5.5rem track. The fault has to be shown on a screen before it can be fixed.

## Acceptance criteria
- [ ] The drawings `chart-templates.html` and `account-move.html` show the tree picker the app uses.
- [ ] The phone number-column fault is shown on a built screen (which chart, which rows) and fixed, or the criterion is closed as already met with the shots that show it.
