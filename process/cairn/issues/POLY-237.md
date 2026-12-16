---
id: POLY-237
title: Dashboard: charts on investment rows
status: backlog
milestone: POLY-M4
parent: null
blocked_by: []
assignee: null
labels: [dashboard]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-16
---

The second half of POLY-226, by the Principal's decision of 2026-12-16. The dashboard's investment rows carry no sparkline while the app knows book value only, because a line that moves on a buy or sell alone reads as performance. Once the end-of-day price feed serves prices, they get one, drawn from market value with the same component.

## Acceptance criteria
- [ ] Each investment row on the dashboard shows a sparkline of its market value over the chosen range, from the price feed.
- [ ] A row with no price for part of the range is drawn as DESIGN states, never as a flat line that reads as a value.
