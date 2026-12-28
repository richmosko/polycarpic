---
id: POLY-300
title: One amount parser in the ledger
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/303
created: 2026-12-28
updated: 2026-12-28
---

First batch of POLY-245 (ledger tidy-ups). The ledger reads a decimal text as signed ten-thousandths in four places: `units()` in `import-ungroup.ts`, `scale4()` in `import-correct.ts` and again in `import-combine.ts`, and `unitsOf()` in `pair.ts`. Three are the same lenient code (they cut a fifth decimal and read an empty text as zero); the fourth is strict and answers null. One module should own it, strict.

No change to what a user can do. The amounts these functions read are written by the database as `numeric(20,4)` text, so the strict form refuses nothing that occurs.

## Acceptance criteria
- [x] One exported parser in `packages/ledger/src/`, with its own test file; the four copies are gone. — packages/ledger/src/units.test.ts: the four files ... use this module and pad nothing by hand
- [x] A text that is not a decimal at the journal's scale throws; it is never read as zero or cut short. — packages/ledger/src/units.test.ts: throws on a text that is not such a decimal
- [x] The correction, ungroup, combine and pairing tests pass unchanged. — tests/db/correct-import-routes, ungroup-routes, combine-routes, correct-import (66 tests) and packages/ledger/src/pair.test.ts, none edited

## Comments

### @team-lead — 2026-12-28

Started under `/work-issue`, the third of the four overnight loops. Branch: `feature/poly-300-one-amount-parser`. The `backend` skill (POLY-299, not yet merged) was read for this: its first use.

**Files:** `packages/ledger/src/units.ts` and `units.test.ts` (new), `import-ungroup.ts`, `import-correct.ts`, `import-combine.ts`, `pair.ts`.

**Expected risk:** `high` (ledger). Two reviewers.

**Decisions**
- Strict, not lenient: a wrong amount text is a fault to stop on, not a zero. Nothing the database writes is refused.
- `pair.ts` keeps its null answer through the same module (`unitsOrNull`); the three others throw.
- Not exported from the package index: it is the ledger's own helper.
- The issue id was moved by hand from 297 to 300: `cairn new` on `main` reused an id that the unmerged POLY-299 branch already holds.

**Estimate:** 40 minutes, $10.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/303. Waits for the Principal's word (overnight run).
