---
id: POLY-242
title: Journal entry card: debits first, credits indented
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [bug, ux, ledger]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-18
---

Reported by the Principal, 2026-12-17: on the Journal entry card under General Ledger, the DR and CR lines are not in the standard form. The standard journal form lists every debit first at the left edge, then every credit below, indented.

Cause: the lines are listed in the order they were entered (`ORDER BY l.entry_id, l.line_no`, `packages/ledger/src/gl-reads.ts`), and `apps/web/src/lib/gl/EntryDetail.svelte` gives both sides the same edge.

A display change only: stored line numbers, the hash chain and the exports keep their order.

## Acceptance criteria
- [ ] Debits come first at the left edge, credits after them with an indent, at desktop and phone width; within a side the entered order is kept.
- [ ] Every read-only view of a posted entry follows the same form; the inventory names them.
- [ ] The New journal entry form keeps the order the user types in.
- [ ] No stored line, hash or export changes.
