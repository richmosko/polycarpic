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
- [ ] seceng reviews the three guard changes this needs: a posted draft re-pointed to its own entry's replacement; "replaced only once reversed" widened to imported entries; and no draft left linked to a reversed entry.

## Comments

### @team-lead — 2026-12-12

Principal, 2026-12-12: this runs as the next loop after POLY-216.

### @team-lead — 2026-12-12

Principal, 2026-12-12: POLY-220 (custodial accounts without a feed) runs first; this issue follows it.

### @team-lead — 2026-12-13

Feature started. Branch: `feature/poly-219-correct-imported-entries`.

### @team-lead — 2026-12-13

Criterion 9 reworded after the inventory (2aaf6ae5 §3) and seceng's preconditions (b5b50e3e §0): three guard changes, not two. The marker rule (S1) already covers imports; the gap is "replaced only once reversed" (R1). The third is new: no draft may stay linked to a reversed entry.
Not decided: who moves the drafts (seceng X5), with the Principal. The inventory's five product points (§7) go to the Principal with the drawn screen.

### @team-lead — 2026-12-13

The Principal's decision, 2026-12-14, on seceng's P1 (seceng-preconditions.md @ b5b50e3e, X5): the stronger option. The database moves every draft of the corrected entry to its replacement by itself; the app never issues that UPDATE, and the D14 exception admits only that definer under X1 to X3.
Not decided: the inventory's five product points (§7), which go to the Principal with the drawn screen.
