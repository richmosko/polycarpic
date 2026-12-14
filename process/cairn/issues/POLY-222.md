---
id: POLY-222
title: Regroup posted entries
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: [ledger, import]
priority: P2
pr: null
created: 2026-12-13
updated: 2026-12-13
---

A manager regroups entries already posted from bank transactions: splits one entry holding several bank transactions into separate entries, or combines two or more entries into one. Nothing returns to For review; each bank line keeps its amount, account and memo, so every reconciled balance holds; each resulting entry balances on its own. Sketch and sizing: `process/cairn/reviews/POLY-219/transfer-split-note.md` (architect, 0642879b). One mechanism: each original is reversed and each bank transaction's draft is routed to a successor entry.

Built in two stages, split first:
- Split: an imported entry may have more than one successor; no hash-chain change. Full tier, about $110-140 (architect's estimate, unmeasured).
- Combine: a chained many-to-one link, so a new chain version; all combined entries share a date. About $60-80 more.

When built, this replaces the POLY-219 decision Q4 ("a grouped entry is corrected whole, never ungrouped"). A wrong transfer match (POLY-71) is a split, each bank leg against Suspense by default.

## Acceptance criteria

- [ ] A manager splits a posted entry holding more than one bank transaction into separate entries, one per bank transaction (or per chosen group), in one step.
- [ ] A manager combines two or more posted imported entries of the same date into one entry holding all their bank transactions.
- [ ] After either, every original is reversed, every bank transaction is tied to exactly one live entry, and none is left tied to a reversed entry or returned to For review.
- [ ] No bank line's amount, account or memo changes; each account's reconciled balance is the same before and after.
- [ ] Every resulting entry balances; a split leg with no category yet posts against Suspense.
- [ ] The trail of each resulting entry shows what it came from, and each original shows what replaced it.
- [ ] seceng rules the guard changes (successor uniqueness, the draft routing, the posted-draft exception) before the build; combine ships only with the new chain version verified end to end.

## Comments

### @team-lead — 2026-12-13

Feature started. Branch: `feature/poly-222-regroup-posted-entries`. The architect's sketch is `process/cairn/reviews/POLY-219/transfer-split-note.md`.
