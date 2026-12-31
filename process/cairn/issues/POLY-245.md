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
updated: 2026-12-28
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
- `busy` (POLY-190): a lock wait over 5 s answers 409 `busy` on fifteen routes, and only the account-move screen says so; the others show their generic failure. One line of wording (ux-designer) for `accounts/api.ts`, `journal/requests.ts`, `transactions/requests.ts` and `bulk.ts`, `custodial/move.ts`, `custodial/create.ts`, `connections/api.ts` and `accounts/bank.ts`. Two mislead today: the Transactions screen says the transaction was changed since you opened it, and bulk post says the server didn't answer (nothing was posted in that part).
- Account names may still hold other invisible characters (POLY-190 advice A4: U+034F, U+2061 to 2064, U+3164, U+FFA0, U+115F, U+1160, U+17B4, U+17B5, U+FE00 to FE0F, U+E0000 to E007F).
- A test that pins the scratch server's log print to `scratch_wait` in `infra/backup/restore-lib.sh` (POLY-190 advice A7): printed after a data load, an ERROR line could carry a row value. **Done in POLY-315** (`tests/infra/restore-log-print.test.ts`).
- From POLY-315: when the scratch server's log holds a NUL byte, `grep` in `scratch_wait` calls it a binary file and prints none of its lines, so a failed start is not explained (nothing leaks). `grep -a` before `clean` would keep the lines. The level filter also matches its pattern anywhere in a line, not only after the log prefix; harmless while the print runs before any load.
- Unmeasured: a deadlock between two transactions that write two entities in opposite order. No such writer exists today.

## Acceptance criteria
- [ ] Each item above is done, or dropped with a reason.

## Comments

### @team-lead — 2026-12-28

Read for the overnight run of 2026-12-28. The batch is not one unattended loop: of its twelve items only one is code that needs nobody's eye. Sorted:

- **Done as POLY-300:** the amount parsers (four copies now, with the correction's).
- **Need a migration (a database function or constraint changes):** the `crypto_wallet` key rename (also a one-way door: the Principal's decision), the exporter-name strip, the invisible characters in account names.
- **Need the Principal's eye on a screen or a sentence:** the `busy` wording on eight screens, the Posted row cut off at phone width.
- **Need a measurement first:** `app.has_role` once per statement (with POLY-200), search's one read per entity.
- **Tests only, CI-only on this Mac:** the scratch server's log pin in `restore-lib.sh`; the permission-matrix deny cell.
- **Code, wider than a tidy-up:** one owner for the rule-then-bank-category order (`rules.ts`, `list.ts`).
- **Drop, with the issue's own reason:** the two-entity deadlock; no such writer exists.

Nothing but the first is started. The issue stays open.

### @team-lead — 2026-12-28

From POLY-300's review: readers of an amount text still outside `units.ts`. Lenient (cut a fifth decimal, read an empty text as zero): `custodial.ts:306`, `dashboard.ts:26`, `gl-reads.ts:66` (sums, which may pass sixteen digits; that explains no digit bound, not the leniency). Strict copies: `index.ts:55`, `packages/posting/src/checks.ts:297` (posting cannot import the ledger). A later slice: a strict sum reader with no digit bound.
