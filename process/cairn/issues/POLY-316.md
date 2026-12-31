---
id: POLY-316
title: Picker on a phone, and the adjust note
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-31
updated: 2026-12-31
---

Two faults in the built account picker, found when the drawings were checked against it (POLY-301, `process/cairn/reviews/POLY-301/review.md`, findings 2 and 3).

1. At 390 wide a found account's path is one line cut with an ellipsis, and the tag at the right is hidden. For a category under a long path ("Non-deductible expenses › Food, Dining, & Alcohol") the tax treatment is then not shown at all.
2. `ADJUST_PICKER_FOOT` (`apps/web/src/lib/journal/copy.ts`) says "3200 Reconciliation adjustments first". That holds in a search. With nothing typed the picker is a tree and the account sits under Equity.

A screen change: drawn first, per the `design` skill.

**Effort:** S.

## Acceptance criteria

- [ ] At 390 wide a found category shows its tax treatment.
- [ ] The Adjust balance note is true with nothing typed and in a search.
- [ ] The issue's record names the `frontend` skill rules used and any that was missing or wrong (the first recorded use POLY-282 and POLY-306 are owed).
- [ ] The drawings (`account-picker.html`, `linked-entries.html`, `correct-imported.html`) and the build agree, checked at 1280 and 390.
