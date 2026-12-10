---
id: POLY-207
title: Tax wrapper and taxable events
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: [POLY-65]
assignee: null
labels: []
priority: P2
pr: null
created: 2026-12-09
updated: 2026-12-09
---

Split from POLY-65 (Principal, 2026-12-10). Raised by the Principal on 2026-12-08 ("will we be able to tag the transfer as ordinary income?", asked of a Roth IRA conversion). POLY-66 is the reader. The architect's options and recommendations are in POLY-65's inventory §3 (D-1, D-2), summarised here.

## Acceptance criteria

- [ ] A custodial account carries a tax wrapper (taxable, traditional, Roth, HSA; others as ruled), asked at creation and fixed afterwards. Recommended form: a `tax_wrapper` column, not new account types.
- [ ] A transfer between the entity's own accounts can carry a taxable event (amount, character, tax year) kept apart from the book entry, so the books show no income that is not income. Recommended form: a `tax_event` table linked to the posted entry.
- [ ] Retirement and HSA contributions, IRA distributions and the after-tax-basis part of a conversion are covered as taxable events, not categories.
- [ ] Income inside a tax-advantaged account is left out of taxable income by the account's wrapper, not by a different tag.
- [ ] seceng reviews the new table and column; the tax questions that are the Principal's are put to them at the ruling.
