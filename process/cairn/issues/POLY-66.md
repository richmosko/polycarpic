---
id: POLY-66
title: Quarterly estimated tax: annualized accrual + safe harbor
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: [POLY-62, POLY-65, POLY-93]
assignee: null
labels: []
priority: null
pr: null
created: 2026-09-27
updated: 2026-12-10
---

PRD §4 Story 4 (round-2 rewrite), §5 FRs. Running accrual per entity/jurisdiction: annualize income to date by tax treatment, derive (1) pending liability = 100% of annualized tax to date minus prepaid-tax balance, (2) two safe-harbor values (prior-year basis, current-year basis) with required payment = lesser minus prepaid balance, (3) the gap between required and pending. Freeze the annualized figure at each jurisdiction's period cutoff (federal: Mar 31/May 31/Aug 31/Dec 31, multipliers 4/2.4/1.5/1) so the upcoming due amount is fixed while accrual continues. Due dates, cutoffs, multipliers, and cumulative required percentages come from a per-jurisdiction, per-filing-year lookup table (data, not code) — e.g. federal 25/50/75/100 (×90% ⇒ 22.5/45/67.5/90), California 30/70/70/100. At filing, export frozen per-period figures for Schedule AI / Form 2210 and the state equivalent. Each payment still posts to a per-jurisdiction prepaid-tax asset account; filing settlement still routes via the entity's tax-classification attribute (expense vs. distribution) from POLY-62. Annualized-installment method is now the feature, not a non-goal — this supersedes the original body text. CPA to confirm trust/pass-through treatment (PRD §10). Source: docs/PRD/index.html

## Comments

### @architect — 2026-11-08

Decomposition 2026-11-08: close-time posting, the filing entry and the per-jurisdiction payable and prepaid accounts are POLY-113. This issue keeps the running accrual, safe harbor, period freezes and the 2210 / Schedule AI export. The app never pays; the gap is measured against the custodial prepaid balance. Blocked by the cap table POLY-93 because a taxpayer's estimate adds income allocated by holders' stakes.

### @team-lead — 2026-12-08

Scope note (Principal, 2026-12-08; detail on POLY-65): `tax.estimate` is specified over year-to-date income by tax-treatment tag from ledger lines (ARCH §4.5). That misses a taxable event with no income line, such as a Roth IRA conversion (ordinary income, posted as a transfer), and it would count dividends and gains earned inside a tax-advantaged account. The estimate must read the taxable events POLY-65's ruling defines beside the tagged lines, and leave out income inside tax-advantaged accounts.

### @team-lead — 2026-12-10

From POLY-65: the tax treatments are the system table tax_tag (code, chart_group), fixed per category at creation and read through the account, never stored on a journal line. This issue reads that list.
