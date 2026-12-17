---
id: POLY-245
title: Ledger tidy-ups
status: backlog
milestone: null
parent: null
blocked_by: []
assignee: null
labels: [ledger]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-16
---

From POLY-189, the items the Principal's cut list of 2026-12-17 leaves for when convenient. None changes what a user can do. No milestone yet.

- The order rule, then bank category, then none is decided in two places (`packages/posting/src/rules.ts`, `list.ts`): one should own it. Filter on the postable accounts inside the find (seceng, optional hardening).
- Two amount parsers: `units()` in `import-ungroup.ts` and `unitsOf()` in `pair.ts`.
- The custodial account type's stored key is still `crypto_wallet`; its label is "Crypto exchange". The rename needs a migration.
- The per-row journal policies call `app.has_role`; the once-per-statement form may speed up long posts. Measure with POLY-200 (same harness).
- Search signs hand-entry amounts with one read per entity on the page (`search.ts`, decorate).
- At phone width the Posted row cuts off "Reconciliation adjustments".
- A permission-matrix deny cell for a definer should need an error, not zero rows (POLY-110 BR-3).
- Widen the exporter-name strip in the owners' mail to \p{Cc}, U+2028, U+2029 and U+061C (POLY-110 BR-2).
- Unmeasured: a deadlock between two transactions that write two entities in opposite order. No such writer exists today.

## Acceptance criteria
- [ ] Each item above is done, or dropped with a reason.
