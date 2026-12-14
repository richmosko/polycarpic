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
updated: 2026-12-14
---

A manager regroups entries already posted from bank transactions: splits one entry holding several bank transactions into separate entries, or combines two or more entries into one. Nothing returns to For review; each bank line keeps its amount, account and memo, so every reconciled balance holds; each resulting entry balances on its own. Sketch and sizing: `process/cairn/reviews/POLY-219/transfer-split-note.md` (architect, 0642879b). One mechanism: each original is reversed and each bank transaction's draft is routed to a successor entry.

Scope, by the Principal's decision of 2026-12-14: this issue ships split only, with no hash-chain change. Combine is POLY-223, which carries the new chain version.

When built, this replaces the POLY-219 decision Q4 ("a grouped entry is corrected whole, never ungrouped"). A wrong transfer match (POLY-71) is a split, each bank leg against Suspense by default.

## Acceptance criteria

- [ ] A manager splits a posted entry holding more than one bank transaction into separate entries, one per bank transaction (or per chosen group), in one step.
- [ ] After a split, the original is reversed, every bank transaction is tied to exactly one live entry, and none is left tied to a reversed entry or returned to For review.
- [ ] No bank line's amount, account or memo changes; each account's reconciled balance is the same before and after.
- [ ] Every resulting entry balances; a split leg with no category yet posts against Suspense.
- [ ] The trail of each resulting entry shows what it came from, and each original shows what replaced it.
- [ ] seceng rules the guard changes (successor uniqueness, the draft routing, the posted-draft exception) before the build.
- [ ] The split screens are designed first (ux-designer), with phone-width and refusal states.

## Comments

### @team-lead — 2026-12-13

Feature started. Branch: `feature/poly-222-regroup-posted-entries`. The architect's sketch is `process/cairn/reviews/POLY-219/transfer-split-note.md`.

### @team-lead — 2026-12-14

Principal, 2026-12-14: "two loops". This issue ships split only; combine is POLY-223. Body and criteria narrowed to match (the combine criterion moved there; a design-first criterion added).
Settled before any ruling, by seceng @ 0b784a3d (seceng-preconditions.md §8): X2 holds as built; one routing definer serves the split and the 1→1 correction (a 1→1 body carries no draft ids); a successor's bank lines are copied from the original's, paired one to one by account, amount and memo, and the split is refused when a line has no exact pairing.
NOT decided, with the Principal: P6 (in a split the request names which bank transactions go together; the database refuses a grouping that leaves one behind, crosses entities or mismatches amounts), and the inventory's Q2, Q4 and Q6, which come with the drawing.
