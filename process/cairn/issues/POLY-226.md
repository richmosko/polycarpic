---
id: POLY-226
title: Dashboard: sparklines and last-fed
status: in-progress
milestone: POLY-M2d
parent: null
blocked_by: []
assignee: null
labels: [dashboard]
priority: P3
pr: null
created: 2026-12-15
updated: 2026-12-16
---

Cut from POLY-63 on 2026-12-15. Source: process/cairn/reviews/POLY-63/inventory.md §1 rows 9 and 10.

## Acceptance criteria
- [ ] Each cash, savings and card row on the dashboard (and a loan row, once loans are listed) shows a sparkline of its balance over the chosen range; an investment row shows none until market values exist (POLY-M4). Names stay readable at phone width.
- [ ] Each fed account shows when it was last fed; a hand-added account shows none.
- [ ] Designed first (ux-designer), with phone width.

## Comments

### @team-lead — 2026-12-16

Tier Standard (the Principal, 2026-12-16). Drawn first with POLY-225. The Principal judges on the drawing whether the sparklines stay: the POLY-63 inventory called them noise for a book-value view.

### @team-lead — 2026-12-16

Decided by the Principal, 2026-12-16 ("approve both"): sparklines stay. Now: cash, savings, card and loan rows, whose ledger balance is the real balance. Investment rows get theirs from market value in POLY-M4, and show none until then. The designer settles the cut-off names at phone width now.
