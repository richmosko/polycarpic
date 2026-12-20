---
id: POLY-242
title: Journal entry card: debits first, credits indented
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [bug, ux, ledger]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/268
created: 2026-12-16
updated: 2026-12-20
---

Reported by the Principal, 2026-12-17: on the Journal entry card under General Ledger, the DR and CR lines are not in the standard form. The standard journal form lists every debit first at the left edge, then every credit below, indented.

Cause: the lines are listed in the order they were entered (`ORDER BY l.entry_id, l.line_no`, `packages/ledger/src/gl-reads.ts`), and `apps/web/src/lib/gl/EntryDetail.svelte` gives both sides the same edge.

A display change only: stored line numbers, the hash chain and the exports keep their order.

## Acceptance criteria
- [x] Debits come first at the left edge, credits after them with an indent, at desktop and phone width; within a side the entered order is kept. — proved: journal-form.spec.ts at 1280 and 390 (popover and Journal entries card); register.test.ts debitFirst (plants U1 and U2 red).
- [x] Every read-only view of a posted entry follows the same form; the inventory names them. — proved: debit-first.static.test.ts covers EntryDetail, ManualPopover and ImportPopover (plant U3 red); ruling §1 and §5 name the views.
- [x] The New journal entry form keeps the order the user types in. — proved: debit-first.static.test.ts, forms never call debitFirst (EntryLines, OpeningDialog, AdjustDialog, DraftRow, LineGrid, UngroupDialog, CombineDialog, CorrectImportDialog); journal-form.spec.ts "posts in the order typed".
- [x] No stored line, hash or export changes. — proved: debit-first.static.test.ts "the read keeps ORDER BY entry, line_no; the exports never call debitFirst".
