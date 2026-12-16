---
id: POLY-212
title: Account move and renumber
status: done
milestone: POLY-M2a
parent: null
blocked_by: [POLY-210]
assignee: null
labels: []
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/247
created: 2026-12-10
updated: 2026-12-16
---

A manager moves a hand-added account to another parent, and account numbers can be changed. Filed from POLY-210 by the Principal's decision of 2026-12-10; until it is built a misplaced account is removed (when unused) and added again. Source: POLY-210's inventory §5.

Tier: Full (changes the account shape guard and moves accounts that hold posted lines; the hash chain is rechecked). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria

- [x] A hand-added, untagged account can be moved to another parent within its class; posted lines are untouched and the hash chain rechecks unchanged. — tests/db/account-move.test.ts: an account moved under a P-NNN parent takes P-001: 1000-002 -> 1000-001-001; tests/db/account-move.test.ts: an account that holds lines (and a child with lines) moves: line count, ids, account_ids, the chain, the head and verify_chain are unchanged; template-made accounts (the Principal's widening): tests/db/account-move-copy.test.ts: the moves numbered as §4 rules: 5200 -> 5181, 5205 -> 5181-001, 5210 -> 5181-002; 3305 -> 3000-001
- [x] A tagged category cannot move to a group where its tax tag is not valid; custodial and system accounts cannot be moved. — tests/db/account-move.test.ts: M6 bad_tag: a living-expense category under the deductible group (R4's text); tests/db/account-move.test.ts: M1 not_editable: a system row (Cash) and a custodial sub-account; a hand account moves
- [x] Numbers stay in tree order after a move; whether a user may choose a number is ruled before the build. — tests/db/account-move.test.ts: a three-level subtree moved from 6000 into a level-2 slot: 6100 -> 6051, 6101 -> 6051-001, 6101-001 -> 6051-001-001 (each N1 case checks text order equals tree order); ruled in process/cairn/reviews/POLY-212/ruling.md §4 (the books give the number), shown by tests/db/account-move.test.ts: N2: parity with an add (a leaf previews the number createAccount gives at the same moment)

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

### @qa-engineer — 2026-12-15

Validate (qa-engineer-212) on 37fb1ac6: green. The Principal's reserved Equity names (not a criterion) are proved by tests/db/reserved-names.test.ts: Add, rename and Edit in Equity answer 422 reserved_name in every folded spelling (case, spaces, ZWSP, soft hyphen, NBSP, full-width), and a case-only rename does too; outside Equity and '<name> 2020' pass; an existing reserved-named row edits without a rename, moves and copies. It went red under three plants (fold removed, fold to lower case only, class test removed) on a9b75432. A move and the GL figures: tests/db/account-move-balances.test.ts. Plants: process/cairn/reviews/POLY-212/qa-plants.md.

### @team-lead — 2026-12-16

PR opened: https://github.com/richmosko/polycarpic/pull/247. QA "validate green" at 37fb1ac6 and the full database suite green at 760bac14 (tests only after 37fb1ac6); seceng pass to 37fb1ac6 and the ruling on the two pgTAP guards (seceng-212-read.md §10); design check passed. CI runs now.

Follow-ups to file after the merge: the wrapped "Computed" chip on a phone sits 4px right of the name (ux: a gap on the row in place of the chip's margin).

### @team-lead — 2026-12-16

Validate passed: qa green, seceng pass, ux pass. CI run 49764067895 green on 5e2744106, all jobs, 14 min 28 s. Merging via PR #247 on the Principal's milestone grant. It is the last issue of POLY-M2a, which closes with it. Closing.
