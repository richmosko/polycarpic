---
id: POLY-212
title: Account move and renumber
status: in-progress
milestone: POLY-M2a
parent: null
blocked_by: [POLY-210]
assignee: null
labels: []
priority: P3
pr: null
created: 2026-12-10
updated: 2026-12-15
---

A manager moves a hand-added account to another parent, and account numbers can be changed. Filed from POLY-210 by the Principal's decision of 2026-12-10; until it is built a misplaced account is removed (when unused) and added again. Source: POLY-210's inventory §5.

Tier: Full (changes the account shape guard and moves accounts that hold posted lines; the hash chain is rechecked). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria

- [ ] A hand-added, untagged account can be moved to another parent within its class; posted lines are untouched and the hash chain rechecks unchanged.
- [ ] A tagged category cannot move to a group where its tax tag is not valid; custodial and system accounts cannot be moved.
- [ ] Numbers stay in tree order after a move; whether a user may choose a number is ruled before the build.

## Comments

### @team-lead — 2026-12-15

Feature started on the Principal's POLY-M2a grant (2026-12-15). Branch: `feature/poly-212-account-move-renumber`. Tier Full. First step: the architect's inventory, then the Principal's decision on whether a user may choose an account number, then the ruling.

### @team-lead — 2026-12-15

Decisions on the inventory (process/cairn/reviews/POLY-212/inventory.md @ 6ef8652c).

The Principal, 2026-12-16:
- Q1: option (a). The app assigns every number; a move renumbers the account and everything under it, and shows the new numbers in a preview before it is saved. Passed over: (b) a number chosen within the parent's range, which can be added later without undoing (a); (c) free choice.

The lead, under the Principal's grant of POLY-M2a:
- Q2: no renumber without a move. It has no meaning under (a).
- Q5: an inactive account may move. An active account never lands under an inactive parent.
- F1 (an add at the fifth number level answers 500) is fixed in this loop: the move reaches the same limit.

NOT decided, both the Principal's: Q3 (whether accounts that came from a template may move) and Q4 (whether an asset may move between the Allocation classes).

### @team-lead — 2026-12-15

The Principal, 2026-12-16, on Q3: option 1. Every ordinary account may move, template-made ones included: no `system_key` and no `custodial_account_id`, the same set as rename, contra and remove. Passed over: hand-added accounts only, which needs a new record of where each account came from and a guess for existing rows. This widens criterion 1 ("a hand-added, untagged account"). Q4 is still open.

### @team-lead — 2026-12-15

The Principal, 2026-12-16, on Q4: allowed, with a notice. An asset may move into, out of or between the four nature parents. The preview says the account will count under its new type in Allocation, for past dates too, and that a real change of investment type is recorded as an entry, not as a move. Passed over: only while the account has no entries; never.
Custodial accounts stay fixed. F2 follows from this: `40_parent_lock` is narrowed to custodial rows, and the moved subtree takes the new parent's `nature_class`.
All of the inventory's questions are now answered; the ruling can be pushed.
