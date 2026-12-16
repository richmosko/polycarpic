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
