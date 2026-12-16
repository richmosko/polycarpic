---
id: POLY-226
title: Dashboard: sparklines and last-fed
status: done
milestone: POLY-M2d
parent: null
blocked_by: []
assignee: null
labels: [dashboard]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/254
created: 2026-12-15
updated: 2026-12-16
---

Cut from POLY-63 on 2026-12-15. Source: process/cairn/reviews/POLY-63/inventory.md §1 rows 9 and 10.

## Acceptance criteria
- [x] Each cash, savings and card row on the dashboard (and a loan row, once loans are listed) shows a sparkline of its balance over the chosen range; an investment row shows none until market values exist (POLY-M4). Names stay readable at phone width. Proved @ 30fdfc756: tests/db/dashboard-rows.test.ts (rowSeries), apps/web/src/lib/dashboard/rows.test.ts, apps/web/tests/e2e/dashboard-rows.spec.ts (1280 and 390); reviews/POLY-226/validation.md.
- [x] Each fed account shows when it was last fed; a hand-added account shows none. Proved @ 30fdfc756: tests/db/dashboard-rows.test.ts (lastFed, failed batch never fresh), rows.test.ts, dashboard-rows.spec.ts (stale, Not fed yet, hand card); reviews/POLY-226/validation.md.
- [x] Designed first (ux-designer), with phone width. Drawn in DESIGN 0.60.0 §5.2 and styled-screens/dashboard.html#rows before the build (POLY-225a).

## Comments

### @team-lead — 2026-12-16

Tier Standard (the Principal, 2026-12-16). Drawn first with POLY-225. The Principal judges on the drawing whether the sparklines stay: the POLY-63 inventory called them noise for a book-value view.

### @team-lead — 2026-12-16

Decided by the Principal, 2026-12-16 ("approve both"): sparklines stay. Now: cash, savings, card and loan rows, whose ledger balance is the real balance. Investment rows get theirs from market value in POLY-M4, and show none until then. The designer settles the cut-off names at phone width now.

### @team-lead — 2026-12-16

Plan (Standard; it stands in for a ruling). Branch `feature/poly-226-dashboard-rows`, cut from the drawings' branch.

1. Drawn truth: DESIGN index 5.2 with `dashboard.html#book` and `#rows` (0.60.0). It states which rows have a sparkline, its points per range, the last-fed and stale rules.
2. The read: each dashboard account row gains its balance series over the hero's range (cash, savings and card rows only) and the time its account was last fed (none for an account added by hand). Amounts stay decimal strings summed in `packages/ledger`. One query per kind for all rows, never one per row. No migration.
3. Last fed means the last import batch that finished well for the feed that now fills the account, not the last attempt. A failed batch never makes a row look fresh.
4. Access: the read stays inside the page's existing session and entity check. A test shows a person without a seat gets neither field.
5. The page stays inside its 2 s budget at persona scale, measured before and after.
6. Built for the finished app: investment rows get the same component at market value in POLY-M4 (POLY-237), so the component takes a series and knows nothing of book or market.
7. Gates: qa's red tests first, then the build, then one review by architect on one sha, with ux-designer on the built shots (1280 and 390, every drawn state).

backend-lead and frontend-lead settle the field names with qa before the reds are written. A migration, a new grant, or a change to who sees what raises the tier: stop and tell the lead.

### @team-lead — 2026-12-16

PR opened: https://github.com/richmosko/polycarpic/pull/254. Closes when it merges. Architect review passed on 30fdfc756; its open point, the before and after figures, is in reviews/POLY-226/validation.md.
