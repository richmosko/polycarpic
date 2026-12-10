---
id: POLY-210
title: Manual accounts anywhere
status: todo
milestone: POLY-M2
parent: null
blocked_by: [POLY-65]
assignee: null
labels: []
priority: P1
pr: null
created: 2026-12-09
updated: 2026-12-09
---

The Principal's requirement, 2026-12-10: the General Ledger is general. A manager adds an account by hand anywhere in the chart, in any class. Importing and custodial accounts are a convenience on top of the ledger, never a requirement: some banks have no aggregator. Examples given: a new loan, a bank account, cash in a safe, a boat, a vehicle, and virtual accounts such as payables and receivables. Runs as the next loop after POLY-65, ahead of POLY-63 (Principal, 2026-12-10). Tier proposed: Full (architect, seceng).

POLY-65 ships an interim guard that admits exactly three account shapes for the app role (ruling Addendum 6). That guard is replaced here, not widened: the guard for a general ledger refuses only what would break the books.

## Acceptance criteria

- [ ] A manager adds an account under any branch of the chart from the Chart of accounts tab; a viewer cannot; non-members get 404.
- [ ] The database guard protects integrity (class and normal side, a valid tax tag where one applies, no tampering with an account a custodial record owns) and admits everything else. Each refusal has a test asserting SQLSTATE and message, and each guard a passing case.
- [ ] The ruling says how a hand-added account relates to a custodial one: whether a manual bank account can later be linked to a feed, and how the same account is kept from existing twice.
- [ ] The ruling says how entries reach an account with no feed (manual journal entry, file import POLY-77), and files what is missing.
- [ ] A manager can hide or remove an unused account; the ruling says what is allowed once entries exist. Move and renumber are ruled in or filed.
- [ ] Whether tax tags apply outside income and expenses is ruled.
- [ ] The PRD states the principle and the requirement (product-manager), and ARCH's layer order reflects it.
- [ ] The add, edit and remove states are designed first (ux-designer).
