# Person template: final (also used for Household)

**Source.** The tree is the one drawn in `categories.html` @ a4c4e050 (lead's pick, point 8). I added the rows marked **+** under the parents the lead named. The same data is in ruling Addendum 3.

**Format.** Each row is `number | name | parent | tag`. The parent is a number; a group root means directly under that group. The names are ux-designer's.

**Not in the template.** The base rows (1000–3100, 4000, 4100 and 4200, 5000, 6000, 7000) come from the `base` template and are not repeated here. 7990 "Uncategorized expenses" exists only on entities that lived before the migration (Q1-B).

## 4000 Income
| number | name | parent | tag |
|---|---|---|---|
| 4250 | Section 1256 contracts, gain or loss | 4000 | section_1256 |
| 4300 | Wages and salary | 4000 | ordinary_income |
| 4350 | Self-employment income | 4000 | ordinary_income |
| 4400 | Interest | 4000 | interest |
| 4405 | Tax-exempt interest | 4400 | tax_exempt_interest |
| 4410 | Bond discount accretion | 4400 | bond_discount |
| 4415 | Bond premium amortization | 4400 | bond_premium |
| 4450 | Dividends | 4000 | ordinary_dividend |
| 4455 | Qualified dividends | 4450 | qualified_dividend |
| 4500 | Rental income | 4000 | ordinary_income |
| 4550 | Other income | 4000 | ordinary_income |
| 4555 | Gifts and inheritances received | 4550 | not_taxable |
| 4560 | Federal income tax refund | 4550 | not_taxable |

## 5000 Investment and income-producing expenses
| number | name | parent | tag |
|---|---|---|---|
| 5050 | Margin and investment interest | 5000 | investment_interest |
| 5100 | Investment advisory and management fees | 5000 | investment_expense |
| 5150 | Rental property | 5000 | rental_expense |
| 5155 | Repairs and maintenance | 5150 | rental_expense |
| 5160 | Property tax | 5150 | rental_expense |
| 5165 | Mortgage interest | 5150 | rental_expense |
| 5170 | Insurance | 5150 | rental_expense |
| 5175 | Management fees | 5150 | rental_expense |
| 5180 | Utilities | 5150 | rental_expense |
| 5200 | Self-employment business expenses | 5000 | business_expense |

## 6000 Deductible personal and itemized expenses
| number | name | parent | tag |
|---|---|---|---|
| 6050 | Charitable donations | 6000 | charitable |
| 6100 | Home mortgage interest | 6000 | mortgage_interest |
| 6150 | Home property tax | 6000 | state_local_tax |
| 6200 | Medical | 6000 | medical |
| 6205 | Doctors and dentists | 6200 | medical |
| 6210 | Health insurance premiums | 6200 | medical |
| 6215 | Prescriptions | 6200 | medical |

## 7000 Non-deductible living expenses (every row `not_deductible`)
| number | name | parent |
|---|---|---|
| 7050 | Auto & Transport | 7000 |
| 7055 | Fuel | 7050 |
| 7060 | Auto insurance | 7050 |
| 7065 | Service and parts | 7050 |
| 7070 | Rideshare, transit and parking | 7050 |
| 7100 | Bills & Utilities | 7000 |
| 7105 | Rent | 7100 |
| 7110 | Utilities | 7100 |
| 7115 | Internet and phone | 7100 |
| 7150 | Cash & ATM | 7000 |
| 7200 | Entertainment | 7000 |
| 7205 | Subscriptions and streaming | 7200 |
| 7210 | Movies and events **+** | 7200 |
| 7215 | Games and hobbies **+** | 7200 |
| 7250 | Food, Dining, & Alcohol | 7000 |
| 7255 | Groceries | 7250 |
| 7260 | Restaurants | 7250 |
| 7265 | Coffee shops | 7250 |
| 7270 | Alcohol and bars | 7250 |
| 7275 | Meal delivery (drawn as 7271; moved to the 5-step) | 7250 |
| 7300 | Gifts & Donations | 7000 |
| 7305 | Gifts given **+** | 7300 |
| 7310 | Non-deductible donations **+** | 7300 |
| 7350 | Health & Fitness | 7000 |
| 7355 | Gym and fitness | 7350 |
| 7400 | Home | 7000 |
| 7405 | Maintenance and repairs | 7400 |
| 7410 | Homeowners or renters insurance | 7400 |
| 7415 | Household supplies | 7400 |
| 7450 | Misc. | 7000 |
| 7455 | Bank fees and charges **+** | 7450 |
| 7460 | Childcare **+** | 7450 |
| 7465 | Education **+** | 7450 |
| 7470 | Life insurance **+** | 7450 |
| 7475 | Pets **+** | 7450 |
| 7500 | Personal Care | 7000 |
| 7550 | Shopping | 7000 |
| 7555 | Clothing | 7550 |
| 7560 | Electronics | 7550 |
| 7600 | Travel | 7000 |
| 7605 | Air travel | 7600 |
| 7610 | Lodging | 7600 |

**Counts.** Income 13, 5000 has 10, 6000 has 7, 7000 has 42: 72 rows in all. The Person template has no level-3 rows.

**Not added.**
- "Personal care" as a child: the parent 7500 Personal Care is the category itself.
- Draft rows the drawn tree already covers under another name:
  - Dining out → Restaurants
  - Shopping → the parent 7550
  - Miscellaneous → Misc.
