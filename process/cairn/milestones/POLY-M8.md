---
id: POLY-M8
name: Estimated Tax
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
after: [POLY-M7, POLY-M5]
---

**Cut from POLY-1.0 on 2026-12-15** (`process/DECISIONS.md`). Runs after POLY-M7 (the cap table) and POLY-M5 (period close, POLY-217).

**Layers:** L6 tax (docs/ARCH §2.1, §11).

**Definition of done:** the estimated-tax accrual, safe harbor and period freezes are correct against the federal and California tables, the 2210 / Schedule AI export works, and income tax payable is brought to the current estimate at each period close with one confirmed entry per jurisdiction.

**Issues:** POLY-207 (tax wrapper and taxable events), POLY-66 (quarterly estimated tax), POLY-113 (period close and tax true-up).

**Lanes:** one, in that order.

**Before the run (the Principal):** the tax questions POLY-207 carries from POLY-65's inventory; the tax year's federal and California tables to test against.
