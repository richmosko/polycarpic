---
id: POLY-189
title: Ledger follow-ups 1
status: backlog
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: [ledger, db, security]
priority: P2
pr: null
created: 2026-12-04
updated: 2026-12-04
---

Follow-ups from the POLY-107 loop (ledger core), none blocking at merge. Sources: `process/cairn/reviews/POLY-107/security-review.md` and `arch-ruling.md` §8.

## Acceptance criteria

- [ ] U2: the database does not force a replacement entry to carry a matching reversal; decide whether to enforce it in a trigger, and build or record the decision.
- [x] U5: a lint that keeps journal SQL inside `packages/ledger`, so posting order is not left to raw SQL elsewhere. — done in POLY-108 (`poly/journal-sql-in-ledger`)
- [ ] U5: an idle-in-transaction timeout (and a lock timeout) for `poly_app`, so an abandoned transaction cannot hold a journal counter lock.
- [ ] ARCH line 348 describes `poly_govern` through a session setting that the settings pin does not allow; align the text with the build.
- [x] `packages/ledger/src/index.test.ts` is a stub; give the package entry a real test or remove the stub (architect F4). — done in POLY-108
- [ ] The reversal's description text ("Reversal of <uuid>") goes to ux-designer for wording (architect F5).
- [ ] seceng's requirements for POLY-114 are carried onto that issue: the tombstone is one-way, it is set before the first delete, and the purge tests re-run through the purge function.

## Comments

### @team-lead — 2026-12-04

From POLY-108 (2026-12-04): the journal-SQL lint and the package entry test were built there and are ticked above. One item added from that loop's inventory (O11): `journal_line.currency` is not tied to its account's currency; nothing refuses a line in a currency other than the account's. To be ruled here.
