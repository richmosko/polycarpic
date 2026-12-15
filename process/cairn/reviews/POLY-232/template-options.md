# POLY-232 task 1: starting category lists for Trust and Corporation

## Read this first

Each entity type gets three candidates, from smallest to largest. Every candidate is a superset of the one before it, so a pick is a size choice, not a rewrite. Rows below show only what a candidate **adds** to the one before it.

| | A. Minimal | B. Standard | C. Detailed |
|---|---|---|---|
| Trust | about 17 rows: one line per Form 1041 income and deduction line | about 45 rows: adds fiduciary-fee and professional-fee children, rental detail, K-1 income, non-deductible upkeep | about 70 rows: adds a principal-receipts parent, fees split between principal and income, trade-or-business detail, bond items |
| Corporation | about 22 rows: sales, interest, dividends, rent, a handful of expense parents; most tagged `business_expense` | about 55 rows: one row per Form 1120 / 1120-S deduction line, each with its own tag | about 85 rows: adds Form 1125-A cost-of-goods detail, Form 1125-E officer pay, meals, benefits, §1231 gains |

**Recommendation: B for the Trust, B for the Corporation.**
- Trust B: the 1041 return asks for fiduciary fees, attorney/accountant fees, taxes and charitable deductions as separate lines. B has a home for each, so the year-end return needs no re-categorizing. The principal-versus-income split (C) matters to the trustee's books (Uniform Principal and Income Act), not to the tax tags, and a user can add it later with a sub-category.
- Corporation B: the 1120 and 1120-S each list about a dozen deduction lines. B gives each its own tag, so the tax report can fill the return from the tags. C is what a bookkeeper wants; a small corporation can add its detail as sub-categories under B's parents.
- A is right only if the Principal wants these two entity types to stay almost as bare as today.

**Two decisions needed beyond the pick** (details under "Open questions"): (1) whether templates may carry equity and balance-sheet rows (distributions, retained earnings, accumulated depreciation), which the person template never has; (2) whether the 5000 group's label, "Investment and income-producing expenses", may read "Operating expenses" for a Corporation.

## Shape and rules used

Same as the person template (migration 0050): a two-level tree under the four groups, numbers by the ARCH scheme (parents step 50 from N050, children step 5 above the parent). Group = first digit: 4000 income, 5000 investment and income-producing expenses, 6000 deductible personal and itemized expenses, 7000 non-deductible living expenses. A tag is valid in one group only (`tax_tag.chart_group`). Tags that exist today and are used here: `ordinary_income`, `interest`, `tax_exempt_interest`, `ordinary_dividend`, `qualified_dividend`, `section_1256`, `bond_discount`, `bond_premium`, `not_taxable` (all income); `investment_interest`, `investment_expense`, `rental_expense`, `business_expense` (5000); `charitable`, `state_local_tax` (6000); `not_deductible` (7000). The base rows (4100/4200 gains, 5000, 6000, 7000) are in every entity already and are not repeated.

Sources (from the IRS forms and instructions as I know them, not re-fetched this session; line numbers deliberately not cited): Form 1041 and instructions (income lines, fiduciary fees, attorney/accountant fees, taxes, charitable deduction, other deductions, §67(e) costs unique to trusts, §265 expenses allocable to tax-exempt income); Form 1120 and 1120-S (deduction lines: salaries, officer pay, repairs, bad debts, rents, taxes and licenses, interest, charitable, depreciation, advertising, pension, benefits), Forms 1125-A and 1125-E, Schedule K (S corporation); Uniform Principal and Income Act (1997) for the principal/income split.

Notation: `number name [tag]`; `*` marks a parent row (children indented under it). A parent carries a tag only where a tag applies to it directly.

---

# TRUST

## Trust A: Minimal

- 4400 Interest [interest]
- 4450 Dividends [ordinary_dividend]
  - 4455 Qualified dividends [qualified_dividend]
- 4500 Rental and royalty income [ordinary_income]
- 4550 Other income [ordinary_income]
  - 4555 Contributions to the trust [not_taxable]
- 5050 Margin and investment interest [investment_interest]
- 5100 Investment advisory fees [investment_expense]
- 5150 Rental property [rental_expense]
- 5200 Fiduciary fees [fiduciary_fee, **new**]
- 5250 Legal, accounting and tax preparation [professional_fees, **new**]
- 6050 Charitable donations [charitable]
- 6150 Property tax [state_local_tax]
- 7050 Other non-deductible expenses [not_deductible]

## Trust B: Standard (A plus)

- 4405 Tax-exempt interest (under 4400) [tax_exempt_interest]
- 4510 Royalties (under 4500) [ordinary_income]
- 4520 Income from partnerships and S corporations (K-1) [ordinary_income]
- 4560 Tax refund (under 4550) [not_taxable]
- 5155 Repairs and maintenance; 5160 Property tax; 5165 Mortgage interest; 5170 Insurance; 5175 Management fees; 5180 Utilities (all under 5150) [rental_expense]
- 5205 Trustee fees; 5210 Co-trustee and special trustee fees (under 5200) [fiduciary_fee]
- 5255 Legal fees; 5260 Accounting; 5265 Tax return preparation; 5270 Appraisal and valuation (under 5250) [professional_fees]
- 6160 State and local income tax [state_local_tax]
- 7050 becomes parent "Trust-held personal property upkeep" (residence or vehicle held for a beneficiary's use): 7055 Maintenance and repairs; 7060 Insurance; 7065 Utilities; 7070 Property tax [not_deductible each]
- 7100 Expenses allocable to tax-exempt income [not_deductible] (§265)
- 7150 Fines and penalties [not_deductible]

## Trust C: Detailed (B plus)

- 4250 Section 1256 contracts, gain or loss [section_1256]
- 4410 Bond discount accretion; 4415 Bond premium amortization (under 4400) [bond_discount; bond_premium]
- 4525 Rental income from K-1; 4530 Interest and dividends from K-1 (under 4520) [ordinary_income; ordinary_income]
- 4600 Principal receipts [not_taxable]: 4605 Gifts to the trust; 4610 Inheritance and estate distributions; 4615 Return of capital; 4620 Life insurance proceeds [not_taxable each]
- 5215 Fees charged to principal; 5220 Fees charged to income (under 5200) [fiduciary_fee]
- 5300 Trade or business expenses [business_expense]: 5305 Wages; 5310 Supplies; 5315 Rent; 5320 Other [business_expense each]
- 6055 Charitable paid from gross income per the trust instrument (under 6050) [charitable]
- 6165 Foreign taxes (under 6160) [state_local_tax]

---

# CORPORATION

(All operating expenses sit in the 5000 group, the only expense group whose tags fit; see Open question 2.)

## Corporation A: Minimal

- 4300 Gross receipts or sales [ordinary_income]
- 4400 Interest [interest]
  - 4405 Tax-exempt interest [tax_exempt_interest]
- 4450 Dividends [ordinary_dividend]
- 4500 Rental income [ordinary_income]
- 4550 Other income [ordinary_income]
- 5100 Cost of goods sold [business_expense]
- 5200 Payroll [business_expense]: 5205 Wages; 5210 Payroll taxes
- 5250 Occupancy [business_expense]: 5255 Rent; 5260 Utilities
- 5300 Professional fees [business_expense]
- 5350 Insurance [business_expense]
- 5400 Interest paid [business_expense]
- 5450 Depreciation and amortization [business_expense]
- 5500 Marketing and advertising [business_expense]
- 5550 Office and general [business_expense]
- 6050 Charitable contributions [charitable]
- 7050 Fines and penalties [not_deductible]
- 7100 Political contributions [not_deductible]
- 7150 Personal expenses paid for owners [not_deductible]

No new tags; every expense carries the generic `business_expense`, so the tax report cannot separate return lines.

## Corporation B: Standard (replaces A's expense rows; one parent per Form 1120 / 1120-S line)

Income: A's rows plus 4305 Product sales and 4310 Services (under 4300); 4510 Royalties (under 4500) [ordinary_income]; 4560 Gain on sale of business assets (under 4550; base gains rows cover capital gains) [ordinary_income].

- 5100 Cost of goods sold [cost_of_goods, **new**]
- 5150 Salaries and wages [compensation, **new**]
- 5160 Officer compensation [officer_compensation, **new**]
- 5200 Repairs and maintenance [repairs_expense, **new**]
- 5250 Bad debts [bad_debt, **new**]
- 5300 Rent [rent_expense, **new**]
- 5350 Taxes and licenses [taxes_licenses, **new**]: 5355 Payroll taxes; 5360 State franchise and income tax; 5365 Business licenses and permits
- 5400 Interest paid [business_interest, **new**]
- 5450 Depreciation [depreciation, **new**]
- 5500 Advertising [advertising, **new**]
- 5550 Employee benefits [employee_benefits, **new**]: 5555 Health insurance; 5560 Retirement plan contributions (until C splits pension out)
- 5600 Professional fees [professional_fees, **new**]: 5605 Legal; 5610 Accounting and tax preparation
- 5650 Other deductions [business_expense]: 5655 Insurance; 5660 Utilities; 5665 Office supplies; 5670 Software and subscriptions; 5675 Travel; 5680 Meals; 5685 Bank and merchant fees; 5690 Dues and training
- 5050 Margin and investment interest [investment_interest] and 5075 Investment advisory fees [investment_expense] (for a corporation holding securities)
- 6050 Charitable contributions [charitable]
- 7050 Fines and penalties; 7100 Political contributions; 7150 Personal expenses paid for owners; 7200 Expenses allocable to tax-exempt income [not_deductible each]

## Corporation C: Detailed (B plus)

- Cost of goods (Form 1125-A), under 5100: 5105 Opening inventory; 5110 Purchases; 5115 Direct labor; 5120 Freight in; 5125 Other direct costs [cost_of_goods each] (closing inventory is an asset adjustment, not a category)
- Officer pay (Form 1125-E), under 5160: 5165 Officer salary; 5170 Officer bonus [officer_compensation each]
- 5575 Pension and profit-sharing (under 5550, split out) [pension_plan, **new**]
- 5685 Meals (50% deductible) moves to a tag: 5680 Meals [meals_50, **new**]
- 5460 Amortization (under 5450 as sibling parent) [amortization, **new**]
- 4565 Gain on sale of business property, §1231 (under 4550) [section_1231, **new**, income group]
- 4250 Section 1256 contracts [section_1256]; 4410/4415 Bond discount, premium [bond_discount; bond_premium]
- 4315 Sales returns and allowances (under 4300): contra income, see Schema gaps
- 5205 Payroll and benefits detail: 5210 Workers' compensation; 5215 Contract labor (1099) [compensation each]
- 5700 Vehicle and equipment [business_expense]: 5705 Fuel; 5710 Leases; 5715 Maintenance
- 6055 Contributions over the 10% limit carried forward (under 6050) [charitable]

---

## Tags to add (migration for POLY-209)

| Tag | Group | Needed by |
|---|---|---|
| fiduciary_fee | investment_expense | Trust A, B, C |
| professional_fees | investment_expense | Trust A, B, C; Corporation B, C |
| cost_of_goods, compensation, officer_compensation, repairs_expense, bad_debt, rent_expense, taxes_licenses, business_interest, depreciation, advertising, employee_benefits | investment_expense | Corporation B, C |
| meals_50, pension_plan, amortization | investment_expense | Corporation C |
| section_1231 | income | Corporation C |

Trust A and Corporation A need only the first two tags (Corporation A none). No tag is placed outside its group above.

## Schema gaps (noted, not worked around)

1. **Contra accounts** (accumulated depreciation, sales returns, owner or shareholder distributions): POLY-215 adds them. C's 4315 depends on it; no candidate uses a contra row in A or B.
2. **Non-P&L template rows.** Migration 0050's person template only inserts income and expense rows (class from the first digit). Trust distributions to beneficiaries (the 1041's distribution deduction), trust principal, and for a Corporation: capital stock, additional paid-in capital, retained earnings, shareholder distributions or dividends paid, shareholder loans, fixed assets and accumulated depreciation are balance-sheet rows. No candidate above includes them; the template table would need class and parent beyond digit 4-or-expense. Without them, a trust distribution has no category and users would post it to Opening Balance Equity or to a 7000 expense, which misstates the trust's result.
3. The tax report's trust distribution-deduction and DNI computations are not tag-driven; the tags here only sort income and deductions.

## Open questions

1. **Equity and balance-sheet rows in templates?** Recommended yes for both types (minimum: Trust "Distributions to beneficiaries"; Corporation "Retained earnings" and "Shareholder distributions"), as a small POLY-209 extension. If no, the list above is complete as is and the gap stands.
2. **Group label for a Corporation.** The 5000 group is labelled "Investment and income-producing expenses". Corporation B puts payroll, rent and cost of goods there. Rename the group per entity type, or leave the label? Placing them in 6000 is not possible: its tags are personal/itemized.
3. **Charitable limits and Form 1120 vs 1120-S.** Candidates serve both; an S corporation passes charitable through on Schedule K, a C corporation deducts it. One list covers both. Confirm no separate S template is wanted.
4. **Trust income tax.** Federal tax paid by the trust is a payment, not an expense, and sits in the Prepaid tax account, so no category is listed. Confirm.
