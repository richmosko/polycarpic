---
id: POLY-321
title: E2E GL fixture: year rollover
status: done
milestone: POLY-M2
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/329
created: 2027-01-01
updated: 2027-01-01
---

Two browser tests went red on every CI run from 2027-01-01 UTC (first seen on PR #328, runs 53250391757 and 53250551184, `e2e` shard 2 of 4): `five-top-levels.spec.ts:42` (the Expenses total is not zero) and `gl.spec.ts:157` (the Groceries register header reads 20.00). An income or expense account counts the current year, from 1 January of today's year (`packages/ledger/src/gl-reads.ts`, `chartBalances` and `accountRegister`). Their books, `apps/web/tests/e2e/gl-fixtures.ts`, date every entry in 2025 or 2026, so from 2027 the year to date is 0.00. The product is right; the fixture assumed the run's year is 2026. Every pull request that runs the browser tests is red until this is fixed.

## Acceptance criteria

- [x] The two tests pass whatever the year of the run: the fixture dates the entries that must fall in the current year, and the one that must fall in the year before it, from the run's own year. — apps/web/tests/e2e/five-top-levels.spec.ts: Expenses carries a total equal to its three groups; apps/web/tests/e2e/gl.spec.ts: Groceries (an expense)
- [x] Each test is shown red with its entry dated outside the current year again. — `process/cairn/reviews/POLY-321/plants-output.txt` (4 of 4)
- [x] No other test of `gl.spec.ts` or `five-top-levels.spec.ts` changes what it proves; a changed expectation is named in the pull request with its reason. — apps/web/tests/e2e/gl.spec.ts: the Petty cash order and the Journal ID link's row, both named in the pull request

## Comments

### @team-lead — 2027-01-01

Plan. The Principal's word to file and start this: "Yes", 2027-01-02, to "Want me to file the year-rollover issue and start the fix now?".

Premise checked: both tests read `gl-fixtures.ts`'s Register Trust; the pages take no date, so the fixture must follow the clock. Both failed twice on an unchanged head.

Change, in `apps/web/tests/e2e/gl-fixtures.ts` only, with Y the run's UTC year: G25 (December groceries) is dated 15 December of Y-1; R25, its reversal across 1 January, is dated 1 January of Y; G26 and its correction are dated 1 January of Y. 1 January is the one day of the year that is never after today. Every other entry keeps its fixed 2025 or 2026 date.

What that moves: Groceries keeps its picture (G26' 20.00 corrected, R25, one year line, G25; header 20.00). On Petty cash G26' becomes the newest row, so the order in the Petty cash test changes from W26, G26', H, U25, W25, O to G26', W26, H, U25, W25, O; the header stays -830.00 and both reversed pairs stay hidden. The fixture's header comment is rewritten to match.

Criteria and proof:
1. Both tests green today (2027), run here and in CI.
2. Two plants: G26 dated in Y-1 (the Expenses total and the Groceries header go to zero), and R25 dated in Y-1.
3. The whole of `gl.spec.ts` and `five-top-levels.spec.ts` run here; the Petty cash order is the one changed expectation.

Not covered: a run that starts its server before midnight UTC on 31 December and reaches these tests after it. Other fixtures with fixed 2026 dates pass today and are not touched.
Expected risk: reviewed (tests). Estimate: 45 minutes, about $10.

### @team-lead — 2027-01-01

PR opened: https://github.com/richmosko/polycarpic/pull/329. Closes when it merges. Review: two reads, no blocking finding, nothing open at 1bed0afcdc91. The plan's two plants became four (one mutation of the year on each file, then the correction's date and the reversal's date alone).
