# POLY-209a: final Trust and Corporation template rows

Source lists: `process/cairn/reviews/POLY-232/template-options.md` (candidate C for both), with the Principal's picks on POLY-209 (2026-12-15) applied.

## How to read

- Columns: number, name, parent (number; `base` = a base row the entity already holds), class, contra, tax tag (`—` = none, balance-sheet rows carry no tag), form line, check.
- Side follows the class (income, liability, equity credit; asset, expense debit); a contra row has the opposite side. Class comes from the first digit (1 asset, 2 liability, 3 equity, 4 income, 5 to 7 expense). The Person seed derives class from "4 or else expense", so the build widens that rule.
- **Check** column: `C` = form, line and label read in the IRS instructions below. `U` = not confirmed; the line is from memory or inference and the note says why. `D` = the two corporate forms differ (the 1120 line is given, then the 1120-S line).
- IRS sources read 2026-12-15 on irs.gov: **Instructions for Form 1041 and Schedules A, B, G, J, K-1 (2025)**; **Instructions for Form 1120 (2025)**; **Instructions for Form 1120-S (2025)**. 2025 is the latest year published on those pages. The blank forms (PDFs) could not be read in this environment, so a label the instructions do not print is marked `U`.
- New tags needed (all unchanged from the options file): `fiduciary_fee`, `professional_fees`, `cost_of_goods`, `compensation`, `officer_compensation`, `repairs_expense`, `bad_debt`, `rent_expense`, `taxes_licenses`, `business_interest`, `depreciation`, `advertising`, `employee_benefits`, `meals_50`, `pension_plan`, `amortization` (all group `investment_expense`) and `section_1231` (group `income`). Equity, asset and liability rows carry no tag.

## TRUST: 54 rows (14 income, 22 in 5000, 5 in 6000, 7 in 7000, 6 equity)

Group labels: unchanged (4000, 5000, 6000, 7000 as today).

### Equity (class equity, credit; parent `base` 3000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 3200 | Contributions to principal | 3000 | no | — | none: gifts and bequests to a trust are not reported as income; no return line | — |
| 3205 | Gifts to the trust | 3200 | no | — | none | — |
| 3210 | Inheritance and estate distributions | 3200 | no | — | none (a K-1 from an estate: the trust's income share goes on the matching 1041 line, not here) | U |
| 3215 | Return of capital | 3200 | no | — | none; reduces basis of the holding (Form 8949 if above basis) | U |
| 3220 | Life insurance proceeds | 3200 | no | — | none | — |
| 3300 | Distributions to beneficiaries | 3000 | **yes (debit)** | — | 1041 line 18 "Income Distribution Deduction" (figured on Schedule B, K-1 per beneficiary); the category does not compute it, DNI is not tag-driven | C |

### Income (class income, credit; parent `base` 4000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 4250 | Section 1256 contracts, gain or loss | 4000 | no | section_1256 | line 4 "Capital Gain or (Loss)" via Form 6781 and Schedule D | U (line 4 C; Form 6781 route from memory) |
| 4400 | Interest | 4000 | no | interest | line 1 "Interest Income" | C |
| 4405 | Tax-exempt interest | 4400 | no | tax_exempt_interest | not on page 1; reported under "Other Information", question 1 | C |
| 4410 | Bond discount accretion | 4400 | no | bond_discount | line 1 (original issue discount is interest) | U |
| 4415 | Bond premium amortization | 4400 | no | bond_premium | line 1 (net against interest) | U |
| 4450 | Dividends | 4000 | no | ordinary_dividend | line 2a "Total Ordinary Dividends" | C |
| 4455 | Qualified dividends | 4450 | no | qualified_dividend | line 2b "Qualified Dividends" | C |
| 4500 | Rental and royalty income | 4000 | no | ordinary_income | line 5 "Rents, Royalties, Partnerships, Other Estates and Trusts, etc." via Schedule E | C |
| 4510 | Royalties | 4500 | no | ordinary_income | line 5 via Schedule E | C |
| 4520 | Income from partnerships and S corporations (K-1) | 4000 | no | ordinary_income | line 5 via Schedule E | C |
| 4525 | Rental income from K-1 | 4520 | no | ordinary_income | line 5 | C |
| 4530 | Interest and dividends from K-1 | 4520 | no | ordinary_income | instructions: K-1 items go "on the corresponding Form 1041 lines", so lines 1 and 2a, not line 5 | C |
| 4550 | Other income | 4000 | no | ordinary_income | line 8 "Other Income" | C |
| 4560 | Tax refund | 4550 | no | not_taxable | none (a refund of a tax deducted earlier can be line 8 income) | U |

### 5000 group (class expense, debit; parent `base` 5000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 5050 | Margin and investment interest | 5000 | no | investment_interest | line 10 "Interest", Form 4952 box checked | C |
| 5100 | Investment advisory fees | 5000 | no | investment_expense | none for most such fees: instructions say costs an individual commonly incurs, "most investment advisory fees", are not deductible; line 15a only for the part unique to a trust | C |
| 5150 | Rental property | 5000 | no | rental_expense | Schedule E, netted into line 5 | C |
| 5155 | Repairs and maintenance | 5150 | no | rental_expense | Schedule E | C |
| 5160 | Property tax | 5150 | no | rental_expense | Schedule E | C |
| 5165 | Mortgage interest | 5150 | no | rental_expense | Schedule E | C |
| 5170 | Insurance | 5150 | no | rental_expense | Schedule E | C |
| 5175 | Management fees | 5150 | no | rental_expense | Schedule E | C |
| 5180 | Utilities | 5150 | no | rental_expense | Schedule E | C |
| 5200 | Fiduciary fees | 5000 | no | fiduciary_fee | line 12 "Fiduciary Fees" | C |
| 5205 | Trustee fees | 5200 | no | fiduciary_fee | line 12 | C |
| 5210 | Co-trustee and special trustee fees | 5200 | no | fiduciary_fee | line 12 | C |
| 5250 | Legal, accounting and tax preparation | 5000 | no | professional_fees | line 14 "Attorney, Accountant, and Return Preparer Fees" | C |
| 5255 | Legal fees | 5250 | no | professional_fees | line 14 for tax-return work; other administration legal fees unique to the trust fall to line 15a | U (split between 14 and 15a) |
| 5260 | Accounting | 5250 | no | professional_fees | line 14, same split | U |
| 5265 | Tax return preparation | 5250 | no | professional_fees | line 14 for the fiduciary return, the decedent's final return, estate and GST returns; not deductible for gift tax and other returns | C |
| 5270 | Appraisal and valuation | 5250 | no | professional_fees | line 15a (instructions: appraisal fees for valuation, distributions or required returns are generally deductible) | C |
| 5300 | Trade or business expenses | 5000 | no | business_expense | line 3 "Business Income or (Loss)" via Schedule C | C |
| 5305 | Wages | 5300 | no | business_expense | Schedule C into line 3 | C |
| 5310 | Supplies | 5300 | no | business_expense | Schedule C into line 3 | C |
| 5315 | Rent | 5300 | no | business_expense | Schedule C into line 3 | C |
| 5320 | Other | 5300 | no | business_expense | Schedule C into line 3 | C |

### 6000 group (class expense, debit; parent `base` 6000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 6050 | Charitable donations | 6000 | no | charitable | line 13 (Schedule A; the deduction is allowed only for amounts paid from gross income under the governing instrument) | U (line 13 number: the 2025 text gives the rule under Schedule A but no "line 13" label) |
| 6055 | Charitable paid from gross income per the trust instrument | 6050 | no | charitable | same | U |
| 6150 | Property tax | 6000 | no | state_local_tax | line 11 "Taxes" (real property tax; state and local limit of $40,000 in the 2025 text) | C |
| 6160 | State and local income tax | 6150 | no | state_local_tax | line 11, same limit | C |
| 6165 | Foreign taxes | 6160 | no | state_local_tax | line 11 (foreign income taxes are outside the limit); the credit route (Form 1116) is not modelled | C |

Parent note: B put 6160 "under" 6150 only by sequence; the seed makes 6160 and 6165 children of 6150 as listed.

### 7000 group (class expense, debit; parent `base` 7000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 7050 | Trust-held personal property upkeep | 7000 | no | not_deductible | none | — |
| 7055 | Maintenance and repairs | 7050 | no | not_deductible | none | — |
| 7060 | Insurance | 7050 | no | not_deductible | none | — |
| 7065 | Utilities | 7050 | no | not_deductible | none | — |
| 7070 | Property tax | 7050 | no | not_deductible | none (a ruled-out cost of ownership under the instructions' "commonly incurred by individuals" test) | C |
| 7100 | Expenses allocable to tax-exempt income | 7000 | no | not_deductible | none; instructions: no deduction for expenses allocable to tax-exempt income, except state income taxes and business expenses (the section 265 number is not printed in the text read) | C |
| 7150 | Fines and penalties | 7000 | no | not_deductible | none | — |

Dropped from candidate C: 4555 "Contributions to the trust" (A and B; replaced by 3205), 4600 to 4620 (moved to equity 3200 to 3220), 5215 and 5220. No category for federal tax paid by a trust.

## CORPORATION: 71 rows (15 income, 44 in 5000, 2 in 6000, 4 in 7000, 6 balance sheet)

Group labels: 5000 reads **"Operating expenses"** for a Corporation. Other groups unchanged (see Q4).

Renumbering note: candidate C placed several rows off the numbering scheme (for example 5205 as a "parent" under Repairs, 5460 beside Depreciation, 5680 Meals a child of 5650). The list below is renumbered to parents at step 50 and children at step 5 above their parent. Names, tags and tag-to-form mapping are C's, except as noted in "Changes to C".

**One list for Form 1120 and 1120-S.** Where the forms differ the cell reads `1120: … / 1120-S: …`. An S corporation reports interest, dividends, rent, royalties and charitable gifts separately on Schedule K, not on page 1.

### Balance sheet

| # | Name | Parent | Class | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|---|
| 1600 | Fixed assets | 1000 (base) | asset (debit) | no | — | Schedule L, buildings and other depreciable assets | U (Schedule L line labels not in the text read) |
| 1605 | Accumulated depreciation | 1600 | asset | **yes (credit)** | — | Schedule L, "less accumulated depreciation" | U |
| 2200 | Shareholder loans | 2000 (base) | liability (credit) | no | — | 1120-S Schedule L line 19 "Loans from shareholders"; 1120 Schedule L: U | D; C for 1120-S, U for 1120 |
| 3200 | Capital stock | 3000 (base) | equity (credit) | no | — | Schedule L (line number not in the text read) | U |
| 3300 | Additional paid-in capital | 3000 | equity | no | — | Schedule L | U |
| 3400 | Shareholder distributions | 3000 | equity | **yes (debit)** | — | 1120: Schedule M-2 distributions / 1120-S: Schedule K line 16d "Distributions" (and Schedule M-2) | D; C for 1120-S, U for 1120 |

Computed, never rows: Retained earnings (1120-S Schedule L line 24 "Retained Earnings" C) and Net income.

### Income (class income, credit; parent `base` 4000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 4250 | Section 1256 contracts, gain or loss | 4000 | no | section_1256 | 1120: Form 6781 into Schedule D / 1120-S: Schedule K (Schedule D) | D, U |
| 4300 | Gross receipts or sales | 4000 | no | ordinary_income | line 1a "Gross receipts or sales" (both forms) | C |
| 4305 | Product sales | 4300 | no | ordinary_income | line 1a | C |
| 4310 | Services | 4300 | no | ordinary_income | line 1a | C |
| 4315 | Sales returns and allowances | 4300 | **yes (debit)** | ordinary_income | line 1b "Returns and allowances" (both forms) | C |
| 4400 | Interest | 4000 | no | interest | 1120: line 5 "Interest" / 1120-S: Schedule K interest income (line not read) | D; C for 1120, U for 1120-S |
| 4405 | Tax-exempt interest | 4400 | no | tax_exempt_interest | 1120: Schedule M-1 / 1120-S: Schedule K lines 16a to 16c (tax-exempt income) | D, U |
| 4410 | Bond discount accretion | 4400 | no | bond_discount | as 4400 | D, U |
| 4415 | Bond premium amortization | 4400 | no | bond_premium | as 4400 | D, U |
| 4450 | Dividends | 4000 | no | ordinary_dividend | 1120: line 4 "Dividends and inclusions" (Schedule C) / 1120-S: Schedule K dividends (line not read) | D; C for 1120, U for 1120-S |
| 4500 | Rental income | 4000 | no | ordinary_income | 1120: line 6 "Gross rents" / 1120-S: Form 8825 and Schedule K (not read) | D; C for 1120, U for 1120-S |
| 4510 | Royalties | 4500 | no | ordinary_income | 1120: line 7 "Gross royalties" (label not in the text read) / 1120-S: Schedule K royalties | D, U |
| 4550 | Other income | 4000 | no | ordinary_income | 1120: line 10 "Other income" / 1120-S: line 5 "Other Income (Loss)" | D, C |
| 4560 | Gain on sale of business assets | 4550 | no | ordinary_income | 1120: line 9 net gain from Form 4797 (label U) / 1120-S: line 4 "Net Gain (Loss) From Form 4797" | D; C for 1120-S, U for 1120 |
| 4565 | Gain on sale of business property, section 1231 | 4550 | no | section_1231 | Form 4797 Part I, flowing to the lines above; 1120-S also Schedule K (section 1231) | U |

### 5000 group, "Operating expenses" (class expense, debit; parent `base` 5000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 5050 | Margin and investment interest | 5000 | no | investment_interest | 1120: line 18 "Interest" / 1120-S: Schedule K line 12c investment interest | D; C for 1120-S, 1120 line C |
| 5100 | Investment advisory fees | 5000 | no | investment_expense | 1120: line 26 "Other deductions" / 1120-S: Schedule K line 12e other portfolio deductions | D, C |
| 5150 | Cost of goods sold | 5000 | no | cost_of_goods | line 2 "Cost of goods sold" (both), computed on Form 1125-A | C |
| 5155 | Opening inventory | 5150 | no | cost_of_goods | Form 1125-A line 1 | U |
| 5160 | Purchases | 5150 | no | cost_of_goods | Form 1125-A line 2 | U |
| 5165 | Direct labor | 5150 | no | cost_of_goods | Form 1125-A line 3 | U |
| 5170 | Freight in | 5150 | no | cost_of_goods | Form 1125-A line 5 "other costs" | U |
| 5175 | Other direct costs | 5150 | no | cost_of_goods | Form 1125-A line 5 | U |
| 5200 | Officer compensation | 5000 | no | officer_compensation | 1120: line 12 / 1120-S: line 7 "Compensation of Officers"; Form 1125-E | D, C |
| 5205 | Officer salary | 5200 | no | officer_compensation | as 5200 | D, C |
| 5210 | Officer bonus | 5200 | no | officer_compensation | as 5200 | D, C |
| 5250 | Salaries and wages | 5000 | no | compensation | 1120: line 13 / 1120-S: line 8 | D, C |
| 5300 | Repairs and maintenance | 5000 | no | repairs_expense | 1120: line 14 / 1120-S: line 9 | D, C |
| 5350 | Bad debts | 5000 | no | bad_debt | 1120: line 15 / 1120-S: line 10 | D, C |
| 5400 | Rent | 5000 | no | rent_expense | 1120: line 16 / 1120-S: line 11 | D, C |
| 5450 | Taxes and licenses | 5000 | no | taxes_licenses | 1120: line 17 / 1120-S: line 12 | D, C |
| 5455 | Payroll taxes | 5450 | no | taxes_licenses | as 5450 | D, C |
| 5460 | State franchise and income tax | 5450 | no | taxes_licenses | as 5450 | D, C |
| 5465 | Business licenses and permits | 5450 | no | taxes_licenses | as 5450 | D, C |
| 5500 | Interest paid | 5000 | no | business_interest | 1120: line 18 / 1120-S: line 13 | D, C |
| 5550 | Depreciation | 5000 | no | depreciation | 1120: line 20 / 1120-S: line 14 (Form 4562) | D, C |
| 5600 | Amortization | 5000 | no | amortization | 1120: line 26 / 1120-S: line 20 "Other Deductions", via Form 4562 Part VI | D; C for lines, U for the Form 4562 route |
| 5650 | Advertising | 5000 | no | advertising | 1120: line 22 / 1120-S: line 16 | D, U (label not printed in the text read; line numbers inferred from the gaps between confirmed lines) |
| 5700 | Employee benefits | 5000 | no | employee_benefits | 1120: line 24 "Employee benefit programs" / 1120-S: line 18 | D, C |
| 5705 | Health insurance | 5700 | no | employee_benefits | as 5700 | D, C |
| 5750 | Pension and profit-sharing | 5000 | no | pension_plan | 1120: line 23 / 1120-S: line 17 "Pension, Profit-Sharing, etc., Plans" | D, C |
| 5800 | Professional fees | 5000 | no | professional_fees | 1120: line 26 / 1120-S: line 20 (no line of its own) | D, C |
| 5805 | Legal | 5800 | no | professional_fees | as 5800 | D, C |
| 5810 | Accounting and tax preparation | 5800 | no | professional_fees | as 5800 | D, C |
| 5850 | Vehicle and equipment | 5000 | no | business_expense | 1120: line 26 / 1120-S: line 20 | D, C |
| 5855 | Fuel | 5850 | no | business_expense | as 5850 | D, C |
| 5860 | Leases | 5850 | no | business_expense | as 5850 (a real-property lease is Rent 5400) | D, C |
| 5865 | Maintenance | 5850 | no | business_expense | as 5850 | D, C |
| 5900 | Other deductions | 5000 | no | business_expense | 1120: line 26 / 1120-S: line 20 | D, C |
| 5905 | Insurance | 5900 | no | business_expense | as 5900 | D, C |
| 5910 | Utilities | 5900 | no | business_expense | as 5900 | D, C |
| 5915 | Office supplies | 5900 | no | business_expense | as 5900 | D, C |
| 5920 | Software and subscriptions | 5900 | no | business_expense | as 5900 | D, C |
| 5925 | Travel | 5900 | no | business_expense | as 5900 | D, C |
| 5930 | Meals | 5900 | no | meals_50 | as 5900; 50% limit applied by the return | D; C for lines, U for the 50% rule (not read) |
| 5935 | Bank and merchant fees | 5900 | no | business_expense | as 5900 | D, C |
| 5940 | Dues and training | 5900 | no | business_expense | as 5900 | D, C |
| 5945 | Workers' compensation insurance | 5900 | no | business_expense | as 5900 | D, C |
| 5950 | Contract labor (1099) | 5000 | no | business_expense | 1120: line 26 / 1120-S: line 20 | D, C |

### 6000 group (class expense, debit; parent `base` 6000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 6050 | Charitable contributions | 6000 | no | charitable | 1120: line 19 "Charitable contributions" / 1120-S: not on page 1, Schedule K line 12a cash and 12b noncash contributions | D, C |
| 6055 | Contributions over the 10% limit carried forward | 6050 | no | charitable | 1120: Schedule on line 19 (carryover is a tax computation) / 1120-S: not applicable (no 10% limit at entity level) | D, U (see Q5) |

### 7000 group (class expense, debit; parent `base` 7000)

| # | Name | Parent | Contra | Tag | Form line | Check |
|---|---|---|---|---|---|---|
| 7050 | Fines and penalties | 7000 | no | not_deductible | none; 1120: Schedule M-1 / 1120-S: Schedule K line 16c nondeductible expenses | D, U for M-1; C for 16c |
| 7100 | Political contributions | 7000 | no | not_deductible | same | D, U / C |
| 7150 | Personal expenses paid for owners | 7000 | no | not_deductible | same (also the distribution or loan route; see Q6) | D, U / C |
| 7200 | Expenses allocable to tax-exempt income | 7000 | no | not_deductible | 1120-S: Schedule K lines 16a to 16c; 1120: Schedule M-1 | D, U |

### Changes to candidate C in the Corporation list (beyond the Principal's picks)

1. Renumbered as above to hold the parent-50 / child-5 scheme (C's 5205, 5215, 5460, 5680, 5700 and 5575 sat off it).
2. C's "Workers' compensation" and "Contract labor" were tagged `compensation` (line 13). Neither is wages: they sit under Other deductions (5945) and as 5950, tagged `business_expense`.
3. "Retirement plan contributions" (B's child of benefits) is dropped: 5750 Pension and profit-sharing replaces it.
4. 5075 (B's second investment-advisory number) became 5100 to keep parents at step 50.
5. Employee benefits keeps one child, Health insurance; "Life and disability" was never in C and is not added.

## Numbering clashes with the Person template

Templates are applied once at entity setup, so a clash never merges two lists in one entity. It matters in three places: (a) a user who changes an entity's type or copies a chart between entities finds the same number meaning another thing, (b) a tax report or filter that treats a number as a stable meaning, (c) a provider-category map built per entity reads the same numbers (POLY-65 keys the map by account id, not number, so it is not affected).

Same number, different meaning (Person at left):
- Trust: 5200 Self-employment business expenses vs Fiduciary fees; 7050 Auto & Transport vs Trust-held personal property upkeep; 7055 Fuel, 7060 Auto insurance, 7065 Service and parts, 7070 Rideshare vs Maintenance, Insurance, Utilities, Property tax; 7100 Bills & Utilities vs Expenses allocable to tax-exempt income; 7150 Cash & ATM vs Fines and penalties.
- Corporation: 4300 Wages and salary vs Gross receipts or sales; 4560 Federal income tax refund vs Gain on sale of business assets; 5150 Rental property vs Cost of goods sold (and 5155 to 5175 rental children vs cost-of-goods children); 5200 Self-employment business expenses vs Officer compensation; 7050 Auto & Transport vs Fines and penalties; 7100 Bills & Utilities vs Political contributions; 7150 Cash & ATM vs Personal expenses paid for owners; 7200 Entertainment vs Expenses allocable to tax-exempt income.
- Same number, same sense, name differs (no clash): 4500, 4550, 5100, 6050, 6150, 4250, 4400 to 4455.
- New ranges with no Person number: 3200 to 3400 (equity), 1600 and 1605, 2200, and all of Corporation 5200 to 5950 above 5200 except those listed.

Person's 3000 to 1900 base rows are shared; no template row uses a base number.

## Bare groups (how POLY-65 seeded them)

Migration 0050 inserts three templates: `base` (17 rows, every entity), `person` (the approved tree, class derived from the first digit: 4 income/credit, else expense/debit) and `bare` (no rows beyond base). `chart_template_for_type` maps person and household to `person`; trust, business and holding to `bare`. `app.apply_chart_template` seeds on entity creation and falls back to `bare` for an unmapped type. Today the three types therefore get 17 base rows and nothing else.

What POLY-209 changes for the build (inputs for the architect, not rulings):
- New template keys `trust` and `corporation` (the key check allows `^[a-z][a-z0-9_]{1,39}$`). `trust` maps to trust; `business` maps to corporation (Q2); `holding` stays `bare` pending Q2.
- `chart_template_account` already has class, normal_side and nullable tax_tag, so equity, asset and liability rows insert without a column change. What is new: class from the first digit must cover 1, 2, 3; normal_side must differ from class for contra rows (POLY-215); parents outside the template are resolved through base `system_key`s, which works for 1000, 2000, 3000, 4000 to 7000 (all base rows hold one).
- Template rows hold no `system_key`, so `apply_chart_template` would insert them a second time on re-run; existing trust and business entities (already seeded bare) get no new rows unless the build runs the seed for them (Q3).
- The 5000 group's label is a base row name; a per-type label needs the corporation template to rename that base row, or a column. The architect's inventory decides.
- The account shape guard (0052): whether it admits equity, asset and liability rows created by the seed (and the template-only parent shapes) is the architect's check. The seeded tax-tagged rows follow the shape the guard already knows (tag only on leaf-or-parent income and expense).

## Open questions for the Principal

1. **Trust income not covered: business income.** Trust C has trade-or-business expenses (5300) but no income row for the receipts, so a trust running a business has nowhere to post sales (1041 line 3). Recommend adding 4350 "Business income" [ordinary_income] to Trust, mirroring Person's 4350.
2. **Which entity types preselect Corporation.** Recommend `business` preselects Corporation; `holding` stays bare, and every type may choose any template in the chooser. Alternative: Holding also preselects Corporation.
3. **Existing trust and business entities.** They hold only the bare groups. Recommend no automatic seeding: the chooser's "apply a template to an existing chart" (the AC on editing templates) is the route, so no user is surprised by 54 or 71 new rows.
4. **Per-type labels for 6000 and 7000.** The Principal settled 5000 ("Operating expenses"). A Corporation's 6000 reads "Deductible personal and itemized expenses" and 7000 "Non-deductible living expenses", which do not fit its rows (charitable gifts, fines, owner personal expenses). Recommend the same mechanism: Corporation 6000 "Deductible contributions", 7000 "Non-deductible expenses". Trust keeps all four labels.
5. **Row 6055 "Contributions over the 10% limit carried forward" (Corporation).** A carryforward is a tax computation, not a transaction, and a 1120-S has no entity-level limit. Recommend dropping it (candidate C included it; the Principal picked C whole, so it stays in the list above until the Principal says drop).
6. **7150 "Personal expenses paid for owners" (Corporation).** For a corporation these are usually shareholder distributions or loans, not an expense. Recommend renaming it "Personal expenses paid for owners (reclassify at year end)" or dropping it in favour of 3400 and 2200; kept as C has it for now.
7. **Bond premium amortization (4415) and Person parity.** Contra now exists. Person's 4415 is a plain credit income row; making Trust and Corporation 4415 a contra row would differ from Person. Recommend keeping it non-contra in all three until POLY-206 shows how it nets.
8. **Trust 4560 "Tax refund" tagged not_taxable.** A refund of a tax that was deducted earlier is taxable (1041 line 8). Recommend renaming it "Federal income tax refund" as Person does, so the tag is true.
9. **Shareholder loans direction.** 2200 is a liability (loans from shareholders). Loans to shareholders are an asset and are not seeded. Recommend leaving it so; a user adds an asset category if needed.
10. **Fixed assets parent.** Placed under base 1000 as 1600 with 1605 beneath it, outside the `nature_class` families (cash, fixed income, marketable, alternative). Recommend confirming with the architect that a nature_class NULL asset parent is allowed (the 0050 guard allows NULL for non-system rows with a parent).

## Unconfirmed rows, by reason

- **Trust:** 3210, 3215 (no return line; treatment from memory), 4250, 4410, 4415, 4560, 5255, 5260, 6050, 6055 (line 13 label absent from the 2025 text read).
- **Corporation, Form 1120 only:** 4405, 4410, 4415, 4510 (line 7), 4560 (line 9), 4565, 5650 (line 22), the Form 1125-A lines under 5150, and every Schedule L / M-2 line (1600, 1605, 3200, 3300, 3400 and 2200 for 1120).
- **Corporation, Form 1120-S only:** 4400, 4450, 4500, 4510 (Schedule K line numbers), 5650 (line 16), 4250, 4405.
- **Rows where the two corporate forms differ:** all rows marked D, chiefly the investment and rental income rows (Schedule K on the 1120-S), 5050, 5100 (Schedule K lines 12c and 12e), 6050 (Schedule K 12a and 12b), the 7000 rows (Schedule K line 16c), and 3400 (Schedule K line 16d).
- Page 1 line numbers 12 to 26 (1120) and 7 to 20 (1120-S) for the deduction rows are confirmed in the 2025 instructions apart from the advertising line.
