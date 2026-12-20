---
id: POLY-262
title: Chart and picker fixes
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [bug, ux]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/268
created: 2026-12-20
updated: 2026-12-20
---

One Standard loop for seven screen fixes the Principal reported, built and merged together because five of them change the same two lists. It holds POLY-239 (chart indent), POLY-240 (picker indent), POLY-241 (picker opens at every level), POLY-260 (one look for top levels), POLY-261 (long names cut short), POLY-242 (journal entry card form) and POLY-258 (viewer chart). Design goes first: the Principal approves the drawing before the build. No migration, no permission change and no new data path is expected; the inventory confirms it or the roster grows.

## Acceptance criteria
- [x] The Principal approves ux-designer's drawing of the picker, the chart indent and the journal entry card, at desktop and phone width, with the account number in the picker list decided there. — proved: Principal approval 2026-12-20 (comment in this file).
- [x] Every acceptance criterion of POLY-239, POLY-240, POLY-241, POLY-242, POLY-258, POLY-260 and POLY-261 is ticked on its own issue with its proving test. — proved: all 24 criteria of POLY-239, 240, 241, 242, 258, 260 and 261 are ticked, each with its proving test.
- [x] The inventory names every screen that uses the picker and every read-only view of a posted entry, and each is checked on the built screens, phone width included. — proved: ruling.md §1 and §5 inventory; design-check.md built screens at 1280 and 390.
- [x] No stored line, hash, export or permission changes. — proved: picker-reads.test.ts K11 (postable set unchanged, viewer gets [] for both lists, no other entity's ids; 9 of 9 green on 8bf31b235, red on the reads before it and on plants D1 and D2); debit-first.static.test.ts (ORDER BY and exports unchanged).

## Comments

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-262-chart-and-picker-fixes`. Standard loop, approved by the Principal 2026-12-20 with the loop grant: the lead decides and records, the drawing is the Principal's to approve, and the merge waits for their word after an executive summary. Roster: ux-designer, frontend-lead, qa-engineer, architect (short ruling and review). No seceng and no backend unless the inventory finds a data path or permission change.

### @team-lead — 2026-12-20

Decisions, 2026-12-20. (1) The Principal approved the drawing with layout B: no account numbers in the picker list or its closed field; a number match in search shows the number. Their change: on desktop the pop-up widens, left edge at the Account field, right edge under the Credit column; phone stays full width. (2) Lead, on the architect's O1: the picker tree is built from ids. The two account-list reads behind Review and Post and New journal entry return parentId and the in-between parent rows, in place of rebuilding parents from path names (which breaks on a name holding the separator or two equal paths, and gives a parent no id to choose it by). This is a server read change the plan did not expect, so backend-lead joins for that read (POLY-262e); the rows come from the same entity under the same role path, and the ruling carries a counted rule for it. Told to the Principal the same turn.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/268. Closes when it merges, and POLY-M2c closes with it. Record: architect verdict K1 to K16 met (da646413d); qa verdict pass, 28 of 28 criteria, 13 of 13 plants (89e530c5f); design check of 54 built shots passes (80dea37cf); CI run 50667133176 on 759bdcf5f green in db, e2e, unit, lint and backup, with cairn red on the print-pdf cleanup flake (POLY-264). Lead rulings during the build are K13 to K16 in the ruling, plus POLY-240's indent steps. Follow-ups: POLY-263, POLY-264.
