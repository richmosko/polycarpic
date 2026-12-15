# POLY-209a: final Trust and Corporation template rows

Source lists: `process/cairn/reviews/POLY-232/template-options.md` (candidate C for both), the Principal's picks on POLY-209 (2026-12-15), and the lead's calls on the questions of the first draft (POLY-209 comment, 2026-12-15).

## Changes from candidate C

Trust:
- Drop 5215 and 5220: they overlap the trustee-fee children (Principal).
- Principal-receipts rows 4600 to 4620 become Equity 3300 to 3320, "Contributions to principal" (Principal).
- Drop 4555 "Contributions to the trust" (in A and B): 3305 "Gifts to the trust" replaces it, and the receipt is not income.
- Add Equity 3400 "Distributions to beneficiaries" (contra) (Principal).
- Add 4350 "Business income": C has trade-or-business expenses (5300) but no row for the receipts; 1041 line 3 needs both.
- Rename 4560 to "Federal income tax refund" and keep it `not_taxable`: a refund of a tax deducted earlier is income, so the generic name made the tag untrue.
- No category for federal tax paid by a trust: it sits in Prepaid tax (lead).
- Group labels unchanged (4000, 5000, 6000, 7000 as today).

Corporation:
- One list for Form 1120 and 1120-S; no separate S template (Principal).
- 4315 "Sales returns and allowances" is a contra income row (Principal).
- Add balance-sheet rows 1600, 1605 (contra), 2200, 3300, 3400, 3500 (contra) (Principal). Retained earnings and Net income are computed lines, never rows.
- 5000 group label reads "Operating expenses" (Principal). The 6000 label reads "Deductible contributions" and the 7000 label "Non-deductible expenses", by the same per-type mechanism (lead): the base labels ("Deductible personal and itemized expenses", "Non-deductible living expenses") describe a person, not charitable gifts, fines and owner expenses.
- Drop 6055 "Contributions over the 10% limit carried forward": a carryforward is a computation, not a transaction (lead).
- Keep 7150 "Personal expenses paid for owners" as C has it (lead). 4415 stays non-contra in all three templates (lead). Loans to shareholders are not seeded; 2200 is loans from shareholders only (lead).
- Renumber the 5000 group to parents at step 50 and children at step 5: C's 5205, 5215, 5460, 5575 and 5680 sat off the scheme, and 5075 became 5100.
- "Workers' compensation" and "Contract labor" were tagged `compensation` (line 13 wages); neither is wages, so they sit under Other deductions (5945) and as 5950, tagged `business_expense`.
- "Retirement plan contributions" (B's child of benefits) is dropped: 5750 Pension and profit-sharing replaces it. Employee benefits keeps one child, Health insurance.

Equity rows start at 3300, not 3200: base holds 3200 "Reconciliation adjustments", so a template row numbered 3200 would break entity creation (architect). Trust: 3300 to 3320 and 3400; Corporation: 3300, 3400, 3500.

Holding stays on the bare template; `business` preselects Corporation; any type may choose any template; existing entities are not seeded (lead).

## How to read

- Columns: number, name, parent (number; `base` = a row every entity already holds), class, contra, tax tag (`—` = none; balance-sheet rows carry no tag), form line, check.
- Side follows the class (income, liability, equity credit; asset, expense debit); a contra row has the opposite side. Class comes from the first digit (1 asset, 2 liability, 3 equity, 4 income, 5 to 7 expense). The Person seed derives class from "4 or else expense", so the build widens that rule.
- **Check**: `C` = form, line and label read on the form or in its instructions. `U` = still unconfirmed, the note says why. `D` = the two corporate forms differ (the 1120 line, then the 1120-S line). `—` = no return line applies, by reading the form.
- Sources read 2026-12-15 on irs.gov: Form 1041 PDF (the current posting prints "2026"; line numbers match the 2025 instructions); Form 1120 (2025, created 9/26/25); Form 1120-S (2025, created 4/7/25); Form 1125-A (Rev. November 2024); Instructions for Forms 1041, 1120 and 1120-S (2025, the latest published). Form 1125-E and Form 4562 were not read.
- New tags needed: `fiduciary_fee`, `professional_fees`, `cost_of_goods`, `compensation`, `officer_compensation`, `repairs_expense`, `bad_debt`, `rent_expense`, `taxes_licenses`, `business_interest`, `depreciation`, `advertising`, `employee_benefits`, `meals_50`, `pension_plan`, `amortization` (group `investment_expense`) and `section_1231` (group `income`). Equity, asset and liability rows carry no tag.

## TRUST: 55 rows (15 income, 22 in 5000, 5 in 6000, 7 in 7000, 6 equity)

### Equity (class equity, credit; parent `base` 3000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 3300 | Contributions to principal | 3000 | no | — | none: no 1041 line takes gifts or bequests to the trust | — |
| 3305 | Gifts to the trust | 3300 | no | — | none | — |
| 3310 | Inheritance and estate distributions | 3300 | no | — | none (a K-1 from an estate puts the trust's income share on the matching 1041 line, not here) | — |
| 3315 | Return of capital | 3300 | no | — | none; reduces basis of the holding (the Form 8949 route was not read) | U |
| 3320 | Life insurance proceeds | 3300 | no | — | none | — |
| 3400 | Distributions to beneficiaries | 3000 | **yes (debit)** | — | 1041 line 18 "Income distribution deduction (from Schedule B, line 15)", K-1 per beneficiary; the category does not compute it (DNI is not tag-driven) | C |

### Income (class income, credit; parent `base` 4000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 4250 | Section 1256 contracts, gain or loss | 4000 | no | section_1256 | line 4 "Capital gain or (loss). Attach Schedule D"; Form 6781 route not read | C line, U route |
| 4350 | Business income | 4000 | no | ordinary_income | line 3 "Business income or (loss). Attach Schedule C (Form 1040)" | C |
| 4400 | Interest | 4000 | no | interest | line 1 "Interest income" | C |
| 4405 | Tax-exempt interest | 4400 | no | tax_exempt_interest | not on page 1; reported under "Other Information", question 1 (instructions) | C |
| 4410 | Bond discount accretion | 4400 | no | bond_discount | line 1 (that original issue discount is interest is not printed on the form) | U |
| 4415 | Bond premium amortization | 4400 | no | bond_premium | line 1, net against interest | U |
| 4450 | Dividends | 4000 | no | ordinary_dividend | line 2a "Total ordinary dividends" | C |
| 4455 | Qualified dividends | 4450 | no | qualified_dividend | line 2b "Qualified dividends" | C |
| 4500 | Rental and royalty income | 4000 | no | ordinary_income | line 5 "Rents, royalties, partnerships, other estates and trusts, etc. Attach Schedule E" | C |
| 4510 | Royalties | 4500 | no | ordinary_income | line 5 | C |
| 4520 | Income from partnerships and S corporations (K-1) | 4000 | no | ordinary_income | line 5 | C |
| 4525 | Rental income from K-1 | 4520 | no | ordinary_income | line 5 | C |
| 4530 | Interest and dividends from K-1 | 4520 | no | ordinary_income | instructions: K-1 items go on the corresponding 1041 lines, so lines 1 and 2a, not 5 | C |
| 4550 | Other income | 4000 | no | ordinary_income | line 8 "Other income. List type and amount" | C |
| 4560 | Federal income tax refund | 4550 | no | not_taxable | none | — |

### 5000 group (class expense, debit; parent `base` 5000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 5050 | Margin and investment interest | 5000 | no | investment_interest | line 10 "Interest. Check if Form 4952 is attached" | C |
| 5100 | Investment advisory fees | 5000 | no | investment_expense | most such fees are not deductible (instructions: costs an individual commonly incurs); the part unique to a trust is line 15a | C |
| 5150 | Rental property | 5000 | no | rental_expense | Schedule E, netted into line 5 | C |
| 5155 | Repairs and maintenance | 5150 | no | rental_expense | Schedule E | C |
| 5160 | Property tax | 5150 | no | rental_expense | Schedule E | C |
| 5165 | Mortgage interest | 5150 | no | rental_expense | Schedule E | C |
| 5170 | Insurance | 5150 | no | rental_expense | Schedule E | C |
| 5175 | Management fees | 5150 | no | rental_expense | Schedule E | C |
| 5180 | Utilities | 5150 | no | rental_expense | Schedule E | C |
| 5200 | Fiduciary fees | 5000 | no | fiduciary_fee | line 12 "Fiduciary fees. If only a portion is deductible under section 67(e), see instructions" | C |
| 5205 | Trustee fees | 5200 | no | fiduciary_fee | line 12 | C |
| 5210 | Co-trustee and special trustee fees | 5200 | no | fiduciary_fee | line 12 | C |
| 5250 | Legal, accounting and tax preparation | 5000 | no | professional_fees | line 14 "Attorney, accountant, and return preparer fees. If only a portion is deductible under section 67(e), see instructions" | C |
| 5255 | Legal fees | 5250 | no | professional_fees | line 14 (portion deductible under 67(e)) | C |
| 5260 | Accounting | 5250 | no | professional_fees | line 14 | C |
| 5265 | Tax return preparation | 5250 | no | professional_fees | line 14 for fiduciary, final and estate returns; not deductible for gift tax and other returns (instructions) | C |
| 5270 | Appraisal and valuation | 5250 | no | professional_fees | line 15a "Other deductions" (instructions: appraisal fees for valuation, distributions or required returns are generally deductible) | C |
| 5300 | Trade or business expenses | 5000 | no | business_expense | line 3 via Schedule C | C |
| 5305 | Wages | 5300 | no | business_expense | Schedule C into line 3 | C |
| 5310 | Supplies | 5300 | no | business_expense | Schedule C into line 3 | C |
| 5315 | Rent | 5300 | no | business_expense | Schedule C into line 3 | C |
| 5320 | Other | 5300 | no | business_expense | Schedule C into line 3 | C |

### 6000 group (class expense, debit; parent `base` 6000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 6050 | Charitable donations | 6000 | no | charitable | line 13 "Charitable deduction (from Schedule A, line 7)"; Schedule A line 1 "Amounts paid or permanently set aside for charitable purposes from gross income" | C |
| 6055 | Charitable paid from gross income per the trust instrument | 6050 | no | charitable | line 13, Schedule A line 1 | C |
| 6150 | Property tax | 6000 | no | state_local_tax | line 11 "Taxes" (real property tax; state and local limit of $40,000 in the 2025 instructions) | C |
| 6160 | State and local income tax | 6150 | no | state_local_tax | line 11, same limit | C |
| 6165 | Foreign taxes | 6160 | no | state_local_tax | line 11 (foreign income taxes are outside the limit); the Form 1116 credit route is not modelled | C |

### 7000 group (class expense, debit; parent `base` 7000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 7050 | Trust-held personal property upkeep | 7000 | no | not_deductible | none | — |
| 7055 | Maintenance and repairs | 7050 | no | not_deductible | none | — |
| 7060 | Insurance | 7050 | no | not_deductible | none | — |
| 7065 | Utilities | 7050 | no | not_deductible | none | — |
| 7070 | Property tax | 7050 | no | not_deductible | none (a cost of ownership an individual commonly incurs, per the instructions) | C |
| 7100 | Expenses allocable to tax-exempt income | 7000 | no | not_deductible | none; instructions: no deduction for expenses allocable to tax-exempt income, except state income taxes and business expenses | C |
| 7150 | Fines and penalties | 7000 | no | not_deductible | none | — |

## CORPORATION: 70 rows (15 income, 44 in 5000, 1 in 6000, 4 in 7000, 6 balance sheet)

Group labels: 5000 "Operating expenses"; 6000 "Deductible contributions"; 7000 "Non-deductible expenses".

**One list for Form 1120 and 1120-S.** Where the forms differ the cell reads `1120: … / 1120-S: …`. The 1120-S page 1 carries only trade or business items (lines 1a to 22); interest, dividends, rent, royalties, capital gains and charitable gifts go to Schedule K.

### Balance sheet

| # | Name | Parent | Class | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|---|
| 1600 | Fixed assets | 1000 (base) | asset (debit) | no | — | Schedule L line 10a "Buildings and other depreciable assets" (both) | C |
| 1605 | Accumulated depreciation | 1600 | asset | **yes (credit)** | — | Schedule L line 10b "Less accumulated depreciation" (both) | C |
| 2200 | Shareholder loans | 2000 (base) | liability (credit) | no | — | Schedule L line 19 "Loans from shareholders" (both) | C |
| 3300 | Capital stock | 3000 (base) | equity (credit) | no | — | 1120: Schedule L line 22 "Capital stock" (a preferred, b common) / 1120-S: line 22 | D, C |
| 3400 | Additional paid-in capital | 3000 | equity | no | — | Schedule L line 23 (both) | C |
| 3500 | Shareholder distributions | 3000 | equity | **yes (debit)** | — | 1120: Schedule M-2 line 5 "Distributions" (cash, stock, property) / 1120-S: Schedule K line 16d "Distributions" and Schedule M-2 | D, C |

Computed, never rows: Retained earnings (1120 Schedule L line 25; 1120-S line 24) and Net income.

### Income (class income, credit; parent `base` 4000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 4250 | Section 1256 contracts, gain or loss | 4000 | no | section_1256 | 1120: line 8 "Capital gain net income (Schedule D)" / 1120-S: Schedule K line 7 or 8a (Schedule D); Form 6781 route not read | D, C lines, U route |
| 4300 | Gross receipts or sales | 4000 | no | ordinary_income | line 1a "Gross receipts or sales" (both) | C |
| 4305 | Product sales | 4300 | no | ordinary_income | line 1a | C |
| 4310 | Services | 4300 | no | ordinary_income | line 1a | C |
| 4315 | Sales returns and allowances | 4300 | **yes (debit)** | ordinary_income | line 1b "Returns and allowances" (both) | C |
| 4400 | Interest | 4000 | no | interest | 1120: line 5 "Interest" / 1120-S: Schedule K line 4 "Interest income" | D, C |
| 4405 | Tax-exempt interest | 4400 | no | tax_exempt_interest | 1120: Schedule K question 9 "tax-exempt interest received or accrued" / 1120-S: Schedule K line 16a "Tax-exempt interest income" | D, C |
| 4410 | Bond discount accretion | 4400 | no | bond_discount | as 4400 (that discount is interest is not printed on the forms) | D, U |
| 4415 | Bond premium amortization | 4400 | no | bond_premium | as 4400 | D, U |
| 4450 | Dividends | 4000 | no | ordinary_dividend | 1120: line 4 "Dividends and inclusions (Schedule C, line 23)" / 1120-S: Schedule K line 5a "Ordinary dividends" | D, C |
| 4500 | Rental income | 4000 | no | ordinary_income | 1120: line 6 "Gross rents" / 1120-S: Schedule K line 2 (Form 8825) or 3 "Other gross rental income" | D, C |
| 4510 | Royalties | 4500 | no | ordinary_income | 1120: line 7 "Gross royalties" / 1120-S: Schedule K line 6 "Royalties" | D, C |
| 4550 | Other income | 4000 | no | ordinary_income | 1120: line 10 "Other income" / 1120-S: line 5 "Other income (loss)" | D, C |
| 4560 | Gain on sale of business assets | 4550 | no | ordinary_income | 1120: line 9 "Net gain or (loss) from Form 4797, Part II, line 17" / 1120-S: line 4 (same label) | D, C |
| 4565 | Gain on sale of business property, section 1231 | 4550 | no | section_1231 | 1120-S: Schedule K line 9 "Net section 1231 gain (loss) (attach Form 4797)"; 1120: Form 4797 Part I treatment not read | D; C for 1120-S, U for 1120 |

### 5000 group, "Operating expenses" (class expense, debit; parent `base` 5000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 5050 | Margin and investment interest | 5000 | no | investment_interest | 1120: line 18 "Interest" / 1120-S: Schedule K line 12c "Investment interest expense" | D, C |
| 5100 | Investment advisory fees | 5000 | no | investment_expense | 1120: line 26 "Other deductions" / 1120-S: Schedule K line 12e "Other deductions" | D, C |
| 5150 | Cost of goods sold | 5000 | no | cost_of_goods | line 2 "Cost of goods sold (attach Form 1125-A)"; 1125-A line 8 feeds it (both) | C |
| 5155 | Opening inventory | 5150 | no | cost_of_goods | Form 1125-A line 1 "Inventory at beginning of year" | C |
| 5160 | Purchases | 5150 | no | cost_of_goods | Form 1125-A line 2 (label not recoverable from the PDF text) | U |
| 5165 | Direct labor | 5150 | no | cost_of_goods | Form 1125-A line 3 "Cost of labor" | C |
| 5170 | Freight in | 5150 | no | cost_of_goods | Form 1125-A line 5 "Other costs (attach schedule)"; that freight-in belongs there is not read from the instructions | C line, U fit |
| 5175 | Other direct costs | 5150 | no | cost_of_goods | Form 1125-A line 5 "Other costs" (line 4 is "Additional section 263A costs") | C |
| 5200 | Officer compensation | 5000 | no | officer_compensation | 1120: line 12 / 1120-S: line 7 "Compensation of officers (attach Form 1125-E)" | D, C |
| 5205 | Officer salary | 5200 | no | officer_compensation | as 5200 | D, C |
| 5210 | Officer bonus | 5200 | no | officer_compensation | as 5200 | D, C |
| 5250 | Salaries and wages | 5000 | no | compensation | 1120: line 13 / 1120-S: line 8 "Salaries and wages (less employment credits)" | D, C |
| 5300 | Repairs and maintenance | 5000 | no | repairs_expense | 1120: line 14 / 1120-S: line 9 | D, C |
| 5350 | Bad debts | 5000 | no | bad_debt | 1120: line 15 / 1120-S: line 10 | D, C |
| 5400 | Rent | 5000 | no | rent_expense | 1120: line 16 / 1120-S: line 11 | D, C |
| 5450 | Taxes and licenses | 5000 | no | taxes_licenses | 1120: line 17 / 1120-S: line 12 | D, C |
| 5455 | Payroll taxes | 5450 | no | taxes_licenses | as 5450 | D, C |
| 5460 | State franchise and income tax | 5450 | no | taxes_licenses | as 5450 | D, C |
| 5465 | Business licenses and permits | 5450 | no | taxes_licenses | as 5450 | D, C |
| 5500 | Interest paid | 5000 | no | business_interest | 1120: line 18 / 1120-S: line 13 "Interest" | D, C |
| 5550 | Depreciation | 5000 | no | depreciation | 1120: line 20 / 1120-S: line 14 "Depreciation from Form 4562 not claimed on Form 1125-A or elsewhere" | D, C |
| 5600 | Amortization | 5000 | no | amortization | 1120: line 26 / 1120-S: line 20 "Other deductions"; Form 4562 Part VI route not read | D, C lines, U route |
| 5650 | Advertising | 5000 | no | advertising | 1120: line 22 / 1120-S: line 16 "Advertising" | D, C |
| 5700 | Employee benefits | 5000 | no | employee_benefits | 1120: line 24 / 1120-S: line 18 "Employee benefit programs" | D, C |
| 5705 | Health insurance | 5700 | no | employee_benefits | as 5700 | D, C |
| 5750 | Pension and profit-sharing | 5000 | no | pension_plan | 1120: line 23 / 1120-S: line 17 "Pension, profit-sharing, etc., plans" | D, C |
| 5800 | Professional fees | 5000 | no | professional_fees | 1120: line 26 / 1120-S: line 20 (no line of its own) | D, C |
| 5805 | Legal | 5800 | no | professional_fees | as 5800 | D, C |
| 5810 | Accounting and tax preparation | 5800 | no | professional_fees | as 5800 | D, C |
| 5850 | Vehicle and equipment | 5000 | no | business_expense | 1120: line 26 / 1120-S: line 20 | D, C |
| 5855 | Fuel | 5850 | no | business_expense | as 5850 | D, C |
| 5860 | Leases | 5850 | no | business_expense | as 5850 (a real-property lease is Rent 5400) | D, C |
| 5865 | Maintenance | 5850 | no | business_expense | as 5850 | D, C |
| 5900 | Other deductions | 5000 | no | business_expense | 1120: line 26 "Other deductions (attach statement)" / 1120-S: line 20 | D, C |
| 5905 | Insurance | 5900 | no | business_expense | as 5900 | D, C |
| 5910 | Utilities | 5900 | no | business_expense | as 5900 | D, C |
| 5915 | Office supplies | 5900 | no | business_expense | as 5900 | D, C |
| 5920 | Software and subscriptions | 5900 | no | business_expense | as 5900 | D, C |
| 5925 | Travel | 5900 | no | business_expense | as 5900 | D, C |
| 5930 | Meals | 5900 | no | meals_50 | as 5900; the 50% limit is applied by the return (rule not read) | D, C line, U rule |
| 5935 | Bank and merchant fees | 5900 | no | business_expense | as 5900 | D, C |
| 5940 | Dues and training | 5900 | no | business_expense | as 5900 | D, C |
| 5945 | Workers' compensation insurance | 5900 | no | business_expense | as 5900 | D, C |
| 5950 | Contract labor (1099) | 5000 | no | business_expense | 1120: line 26 / 1120-S: line 20 | D, C |

### 6000 group, "Deductible contributions" (class expense, debit; parent `base` 6000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 6050 | Charitable contributions | 6000 | no | charitable | 1120: line 19 "Charitable contributions" / 1120-S: not on page 1; Schedule K line 12a "Cash charitable contributions" and 12b "Noncash charitable contributions" | D, C |

### 7000 group, "Non-deductible expenses" (class expense, debit; parent `base` 7000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 7050 | Fines and penalties | 7000 | no | not_deductible | none; 1120-S: Schedule K line 16c "Nondeductible expenses"; 1120: Schedule M-1 (its printed items name depreciation, charitable contributions, travel and entertainment; fines are not named) | D; C for 16c, U for 1120 |
| 7100 | Political contributions | 7000 | no | not_deductible | same | D; C for 16c, U for 1120 |
| 7150 | Personal expenses paid for owners | 7000 | no | not_deductible | same | D; C for 16c, U for 1120 |
| 7200 | Expenses allocable to tax-exempt income | 7000 | no | not_deductible | same | D; C for 16c, U for 1120 |

## The 17 new tax tags: display names and glosses

For the "What each tax treatment means" disclosure (labels live in `apps/web/src/lib/accounts/copy.ts`). Names follow the form's own label where it has one; a name that differs from the designer's drawing is marked. Every tag but the last sits in the 5000 group (`investment_expense`); `section_1231` sits in the income group. Glosses use the wording of the 2025 form and instructions; none promises a deduction, because limits apply.

| Tag | Display name | Gloss | Form label behind it |
|---|---|---|---|
| fiduciary_fee | Fiduciary fees | What a trust pays its trustee or other fiduciary to administer it; deductible only for the part that would not arise if an individual owned the property. | 1041 line 12 |
| professional_fees | Professional fees | Fees to lawyers, accountants and tax preparers; for a trust, those for the trust's own tax returns and administration are the deductible ones. | 1041 line 14 "Attorney, accountant, and return preparer fees" |
| cost_of_goods | Cost of goods sold | What it cost to buy or make the goods you sold: opening inventory, purchases, direct labor and other direct costs. | 1120 and 1120-S line 2; Form 1125-A |
| compensation | Salaries and wages | Pay to employees other than officers, before employment credits. | 1120 line 13; 1120-S line 8 (drawn as "Salaries and wages", unchanged) |
| officer_compensation | Compensation of officers | Pay to the corporation's officers; reported with Form 1125-E. | 1120 line 12; 1120-S line 7 (drawn "Officer compensation", changed to the form's label) |
| repairs_expense | Repairs and maintenance | Costs of keeping business property in working order, not of improving it. | 1120 line 14; 1120-S line 9 |
| bad_debt | Bad debts | Money owed to the business that it has written off as uncollectable. | 1120 line 15; 1120-S line 10 |
| rent_expense | Rent | Rent paid for business property. | 1120 line 16; 1120-S line 11 |
| taxes_licenses | Taxes and licenses | Payroll, franchise and other business taxes and license fees; not federal income tax. | 1120 line 17; 1120-S line 12 |
| business_interest | Business interest | Interest on money the business borrowed for its operations; limits can apply (drawn as "Business interest", unchanged; the form says "Interest"). | 1120 line 18; 1120-S line 13 |
| depreciation | Depreciation | The yearly share of the cost of equipment and buildings the business is allowed to deduct. | 1120 line 20; 1120-S line 14 |
| amortization | Amortization | The yearly share of the cost of intangible assets, such as acquired goodwill, written off over time; entered through Form 4562. | 4562 Part VI (route not read); lands on 1120 line 26, 1120-S line 20 |
| advertising | Advertising | Costs of promoting the business. | 1120 line 22; 1120-S line 16 |
| employee_benefits | Employee benefit programs | Health insurance and similar programs for employees, apart from pension plans. | 1120 line 24; 1120-S line 18 (drawn "Employee benefits", changed to the form's label) |
| pension_plan | Pension and profit-sharing plans | Contributions the business makes to employees' retirement plans. | 1120 line 23; 1120-S line 17 (drawn "Pension and profit-sharing", form adds "plans") |
| meals_50 | Meals (50%) | Business meals, where only part of the cost is deductible (generally half). | the 50% rule was not read in the forms or instructions (unconfirmed); name unchanged |
| section_1231 | Section 1231 gain | Gain on selling property used in the business, such as equipment or a building held over a year; reported on Form 4797. | 1120-S Schedule K line 9 "Net section 1231 gain (loss)" |

## Tax-classification names (the drawing against the app)

The app already shows (`apps/web/src/lib/entities/copy.ts`): `business_pass_through` "Business, pass-through" and `business_c_corp` "Business, C-corp"; for a household or other parent, "Pass-through to members". The drawing's "C corporation" and "Pass-through to owners" are not the app's names. **The app's names stand**: "Business, pass-through" and "Business, C-corp", and the drawing is corrected to them. The classification decides tax accrual, not the template; Corporation is preselected for both.

## Numbering clashes with the Person template

Templates apply once at entity setup, so a clash never merges two lists in one entity. It matters when a user copies a chart between entities or changes an entity's type, and for any report that treats a number as a stable meaning. The provider-category map keys by account id, not number, so it is not affected.

Same number, different meaning (Person first):
- Trust: 5200 Self-employment business expenses vs Fiduciary fees; 7050 Auto & Transport vs Trust-held personal property upkeep; 7055 Fuel, 7060 Auto insurance, 7065 Service and parts, 7070 Rideshare, transit and parking vs Maintenance and repairs, Insurance, Utilities, Property tax; 7100 Bills & Utilities vs Expenses allocable to tax-exempt income; 7150 Cash & ATM vs Fines and penalties.
- Corporation: 4300 Wages and salary vs Gross receipts or sales; 4560 Federal income tax refund vs Gain on sale of business assets; 5150 Rental property vs Cost of goods sold, and the rental children 5155 to 5180 vs cost-of-goods children 5155 to 5175; 5200 Self-employment business expenses vs Officer compensation; 7050 Auto & Transport vs Fines and penalties; 7100 Bills & Utilities vs Political contributions; 7150 Cash & ATM vs Personal expenses paid for owners; 7200 Entertainment vs Expenses allocable to tax-exempt income.
- Same number, same sense (name differs, no clash): 4350 Business income vs Self-employment income, 4250, 4400 to 4455, 4500, 4550, 5100, 5050, 6050, 6150 and Trust 4560.
- No Person number in these ranges: 1600, 1605, 2200, 3300 to 3500, and Corporation 5250 to 5950 except 5150 to 5200 above.

## Bare groups (how POLY-65 seeded them)

Migration 0050 inserts three templates: `base` (17 rows, every entity), `person` (the approved tree; class from the first digit, 4 income/credit, else expense/debit) and `bare` (no rows beyond base). `chart_template_for_type` maps person and household to `person`; trust, business and holding to `bare`. `app.apply_chart_template` seeds on entity creation and falls back to `bare` for an unmapped type. Today those three types hold the 17 base rows and nothing else.

Inputs for the architect's inventory (observations, not rulings):
- New template keys `trust` and `corporation` fit the key check (`^[a-z][a-z0-9_]{1,39}$`). Map trust to `trust` and business to `corporation`; holding stays `bare`.
- `chart_template_account` already has class, normal_side and a nullable tax_tag, so equity, asset and liability rows insert without a column change. New: class from the first digit must cover 1, 2 and 3; normal_side must differ from class for contra rows (POLY-215); parents outside the template resolve through base `system_key`s, and 1000, 2000, 3000 and 4000 to 7000 all hold one.
- Template rows hold no `system_key`, so a second seed run would insert them again; existing trust and business entities get no rows unless the build runs the seed for them (decided: it does not).
- A per-type label for the 5000, 6000 and 7000 groups renames a base row (or adds a column); the architect decides which.
- Whether the account shape guard (0052) admits seeded equity, asset and liability rows, and an asset parent with a NULL nature_class (1600): the architect's check. 0050's guard allows a NULL nature_class for a non-system asset row with a parent.

## Still unconfirmed

- Trust: 3315 (Form 8949 route); 4250 (Form 6781 route); 4410 and 4415 (discount and premium treated as line 1 interest).
- Corporation: 5160 (Form 1125-A line 2 label did not extract from the PDF; the line number is confirmed by sequence); 5170 (whether freight-in is "other costs"); 5600 (Form 4562 Part VI route); 5930 (the 50% meals rule); 4250 (Form 6781 route); 4410 and 4415; 4565 for Form 1120 (Form 4797 Part I treatment); 7050 to 7200 for Form 1120 (Schedule M-1 does not name them).
- Not read at all: Form 1125-E, Form 4562, Form 4797, Form 6781, Form 8949.
