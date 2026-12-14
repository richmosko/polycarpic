---
id: POLY-219
title: Correct imported entries
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: [ledger, import]
priority: P1
pr: null
created: 2026-12-12
updated: 2026-12-13
---

A manager corrects an entry that was posted from an imported bank transaction: change its category, split it across accounts, or fix its description. Today a correction works only on hand-made entries; an imported entry can be changed only by posting a second, separate reclassification entry. Raised by the Principal, 2026-12-12, as a gap that matters for everyday use. Design sketch: `process/cairn/reviews/POLY-216/architect-points.md` §4 @ 170e8e9f (not a ruling).

## Acceptance criteria

- [ ] A manager corrects a posted imported entry: the original is reversed and a replacement is posted, in one step, and the replacement stays tied to the same bank transaction.
- [ ] The line on the linked account (amount, date, account) cannot change in a correction; only the manager's lines, memo and description can.
- [ ] The simplest case is one action: change the category of a posted imported transaction.
- [ ] A split works: one imported amount across two or more accounts.
- [ ] The replacement passes every import check the original passed; the bank transaction stays posted and is never offered for review again.
- [ ] A viewer cannot correct; a correction of a corrected or reversed entry is refused.
- [ ] The corrected entry shows that it was corrected, by whom and when, and links to the original.
- [ ] The correction screen is designed first (ux-designer), with phone-width and refusal states.
- [ ] seceng reviews the two guard changes this needs (a draft re-pointed to its replacement; the marker rule widened to imported entries).

## Comments

### @team-lead — 2026-12-12

Principal, 2026-12-12: this runs as the next loop after POLY-216.

### @team-lead — 2026-12-12

Principal, 2026-12-12: POLY-220 (custodial accounts without a feed) runs first; this issue follows it.

### @team-lead — 2026-12-13

Feature started. Branch: `feature/poly-219-correct-imported-entries`.
