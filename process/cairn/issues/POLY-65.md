---
id: POLY-65
title: Transaction categorization + tax-treatment tagging
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-191]
assignee: null
estimate.cost_usd: "165.00"
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/216
created: 2026-09-27
updated: 2026-12-10
---

PRD §4 Story 3: categories and tax-treatment tags on posted transactions, and the bank's category as a second suggestion source. Ruling: `process/cairn/reviews/POLY-65/ruling.md`.

## Acceptance criteria

- [x] The chart uses four-digit numbers, and live entities are renumbered in one migration with a postcondition; an export taken before the migration still rechecks `unchanged` (ruling §3; decision 5). — tests/db/chart-migration.test.ts: "0049 + 0050 over planted rows" (renumbering, postcondition, rollback; S36 plants), tests/db/chart-export-recheck.test.ts: "the chain and its head taken from the database before the migrations equal the chain and the route's export header after them, and recheck answers `unchanged`"
- [x] New entities are seeded from templates held as data: Person and Household get the Person template the Principal approved; Trust, Business, Holding and user-defined types get the bare groups (ruling §5; decision 7). — tests/db/chart-seed.test.ts: "holds the 17 base rows, each found by system_key with its ruled number and parent"; tests/db/chart-templates.test.ts: "the seed per entity type (§10.2)"
- [x] A manager adds a category under Income or one of the three expense groups, and renames one; the server assigns the number by the numbering rule; a viewer reads only; a non-member gets 404 (ruling §2, §8; decisions 4, 6). — tests/db/chart-routes.test.ts: "a manager adds a category: 201 {id, number} …", "a manager renames a category: 200 {id} … a viewer gets 404", "a viewer, a non-member, an unknown entity and a malformed id all answer one identical 404 not_found"; apps/web/tests/e2e/chart.spec.ts (add and rename in the page, viewer reads only)
- [x] Every category carries one tax tag from the system list that is valid for its group, fixed at creation; the database refuses a wrong-group tag, an untagged category, and a second liability account on one custodial (ruling §4; decision 8; lead's call (a)). — tests/db/chart-shape.test.ts: "a tag from another group is refused 23514 …", "a superuser insert with a wrong-group tag is refused 23514 …", "no tag is refused 42501 with the row policy text", "a second liability on one custodial is refused 23505 naming the index"
- [x] Roots and groups cannot be posted to; a rule pointing at an old root suggests nothing (ruling §6; lead's call (b)). — tests/db/chart-postable.test.ts: "P1: journal_line_12_postable (every inserter)" (a line on a root or group is refused 23514); tests/db/posting-list.test.ts: "a rule whose account is not postable suggests nothing (RR1)"; apps/web/tests/e2e/transactions.spec.ts: the list case (a rule on a group root leaves its row bare)
- [x] Import stores the bank's category in its own bounded, filtered column, outside the dedup hash; a manager maps a bank category to a category; the suggestion order is rule, then bank category, then none, and the review shows the source (ruling §7; comment 2026-12-06). — tests/db/chart-provider-ingest.test.ts (stored cleaned, bounded, outside the identity), tests/db/chart-provider-category.test.ts (column bounds, dedup hash, map table), tests/db/chart-routes.test.ts ("GET and PUT …/provider-categories"), tests/db/posting-bank-basis.test.ts (Post on the bank basis), tests/db/posting-list.test.ts: "the order is rule, then bank category, then none: the rule wins and names itself; a mapped bank category alone proposes its account with the bank category as source; neither proposes nothing"; apps/web/tests/e2e/bank-categories.spec.ts (the table and the picker)
- [x] A posted transaction shows each line's category, number and tax tag on Transactions' Posted tab (ruling §8; PRD §5 FR; POLY-M2 definition of done). The Journal ID entry popover is not in this loop: it comes with the General Ledger screens issue (POLY-206), which shows the same fields there. — tests/db/posting-list.test.ts: "the Posted tab (D54, addendum 7)": "one row per bank transaction, with the manager's lines" (number, taxTag and group path on each line)
- [x] The blocked-card case has design text (comment 2026-12-06). — apps/web/tests/e2e/bank-categories.spec.ts: "the row on a card without a liability account says so, is selectable, and offers no Post"; packages/ledger/src/posting-text.test.ts (the card_account_missing text)
- [x] `import_batch.needs_category` is dropped (ruling §1). — tests/db/chart-migration.test.ts: "import_batch.needs_category is gone"
- [x] ARCH §2.4, §3.2 and §3.6 match the build, and journal lines carry no category or tag column (decision 2). — process/cairn/reviews/POLY-65/architect-build-review.md (ARCH sections against the build, with ae33032e's correction); tests/db/ledger-tables.test.ts: "journal_entry and journal_line carry exactly the ruled columns, nullability as ruled"

## Comments

### @architect — 2026-10-02

Scope addition (team-lead ruling, 2026-10-02): the General Ledger screens fold into this issue. (1) Chart-of-accounts tree: category → account → sub-account, with balances and a custodial marker (ChartTree DTO). (2) Account register page: the lines hitting one account in date order, with a running balance, each linking to its full entry, reached by clicking an account in the tree with a breadcrumb back (AccountRegister DTO). Read-only for all roles. Source: ARCH §2.4 @ 884748c; DESIGN sidebar IA (Principal, 2026-10-02).

### @architect — 2026-11-08

Decomposition 2026-11-08: realised-gain income accounts split by holding period only (short-term, long-term); jurisdiction is a tax-side concern (ARCH §3.6). A rule's auto-post counts as confirmation.

### @team-lead — 2026-12-06

From POLY-191 (Principal, 2026-12-06): the aggregator's own category becomes the second source of an account suggestion. Order of trust: (1) the entity's own rule, (2) the aggregator's category mapped to an account, (3) no account yet. Today the category exists only inside `raw_transaction_payload`, which no screen reads (POLY-191 decision 4), and nothing in PRD or ARCH specifies its use. For this issue's ruling: the import step copies the provider's category into a column of its own on the raw row (so the payload stays unread), a mapping from provider category to an account or category of the entity's chart, and the suggestion shown with its source named ("Suggested by the bank's category") so it is not mistaken for a rule. seceng reviews the new column as bank-supplied text (POLY-191 D31).

### @team-lead — 2026-12-06

From POLY-191 (ruling addendum 12): once sub-accounts can be added, a card or tax authority can hold two liability sub-accounts. POLY-191 then blocks that card's rows as unmapped_account and refuses the post (G5). This issue needs a way to mark which account is the card's, and design text for the blocked case.

### @team-lead — 2026-12-08

Scope note for this issue's ruling (Principal, 2026-12-08: "will we be able to tag the transfer as ordinary income?", asked of a Roth IRA conversion). As designed, no. The ruling must answer three things before the tag is built:

1. **A taxable event with no income line.** A Roth conversion is a transfer between two of the entity's own accounts, so it posts asset to asset (through Cash in Transit when the dates differ, ARCH §4.3) and has no income line to carry a tax-treatment tag. The books are right to show no income. The tag therefore cannot be only a label on an income or expense line: a transfer needs a way to be marked as a taxable event with an amount and a character (ordinary income), kept apart from the book entry.
2. **A tax wrapper on custodial accounts.** `account_type` is checking, savings, brokerage, crypto_wallet, credit_card or tax_authority; nothing tells a traditional IRA from a Roth, an HSA or a taxable brokerage account. Without it the system can neither recognise a conversion nor leave income inside a tax-advantaged account out of taxable income.
3. **The tag vocabulary.** ARCH lists only `st_gain` and `lt_gain` ("widened by the tax work"). The list needs at least ordinary income, and a decision on the cases where book and tax differ: IRA distributions, dividends and gains inside an IRA, and the non-taxable part of a conversion when the IRA holds after-tax basis.

Nothing in PRD or ARCH specifies any of this today. POLY-66 reads whatever this ruling produces (note there).

### @team-lead — 2026-12-09

Feature started. Branch: `feature/poly-65-categorization-tax-tagging`. Tier: Full (architect, seceng), confirmed by the Principal 2026-12-10.

### @team-lead — 2026-12-09

Principal's decisions, 2026-12-10 (before the ruling; the architect's inventory is the basis):

1. **Split approved.** This issue keeps categories, tax tags and the bank's category. General Ledger screens, the tax wrapper with taxable events, and rule auto-post become their own issues (filed with the ruling).
2. **Category = account; the tax tag is fixed on the account.** No category or tag column on `journal_line`; ARCH §3.2 is corrected.
3. **No Draws branch for living costs.** All spending stays in the income statement. Equity keeps draws and distributions for money paid out to an owner.
4. **Three top-level expense groups:** 5000 Investment and income-producing expenses; 6000 Deductible personal and itemized expenses; 7000 Non-deductible living expenses.
5. **Four-digit account numbers, in this loop.** Only the leading digit is strict (1 Assets, 2 Liabilities, 3 Equity, 4 Income, 5/6/7 the expense groups). Hierarchy comes from the parent link, never from the digits. Template accounts use ranges with gaps. Existing entities are renumbered in the same migration as the new seed.
6. **Numbers for accounts added later:** directly under a top-level group, the next free four-digit number in that group's range (steps of ten; the suffix when the range is full); beneath a category or for a custodian's sub-account, the parent's number plus a suffix (7100-001, 1100-001).

Not decided yet: chart templates per entity type (the Principal wants them; scope open), the tag vocabulary, how a card's liability account is identified, and what happens to existing rules that point at the old roots.

### @team-lead — 2026-12-09

Principal's decisions, 2026-12-10, continued:

7. **Chart templates.** This loop builds the template mechanism, applies a template by entity type, and writes the Person template (also used for Household). Trust, Business and Holding get the bare groups. The Trust and Corporation templates and a chooser at entity setup are a new issue. The Person template's category names go to the Principal as a draft before the build.
8. **Tag list approved**, one tag per kind the tax calculation treats differently. Income: ordinary income, interest, tax-exempt interest, ordinary dividend, qualified dividend, short-term gain, long-term gain, not taxable. 5000 group: investment interest, investment expense, rental expense, business expense. 6000 group: charitable, mortgage interest, state and local tax, medical. 7000 group: not deductible. The Principal asked for Section 1256 (60/40 treatment) and bond premium / discount amortization to be added. The list is system-owned and grows by migration. Retirement and HSA contributions are transfers, so they go to the taxable-events issue; no form or line numbers on accounts.
9. **Sort order** is by account number as text, which is also tree order; pickers search by name (lead's design default).

Lead's calls under the loop (reversible by the Principal): (a) this loop lets a user add accounts only under Income and the three expense groups, so a card cannot gain a second liability account and no card marker is built (inventory D-4, option 4a); the blocked case still gets design text. (b) An existing rule that points at an old root stops suggesting once roots are unpostable; only fake data holds such rules.

### @team-lead — 2026-12-09

Principal's decision 10, 2026-12-10: **the Person template is nested.** Under 7000 the top level is the Principal's own list, modelled on ten years of their records: Auto & Transport; Bills & Utilities; Cash & ATM; Entertainment; Food, Dining, & Alcohol; Gifts & Donations; Health & Fitness; Home; Misc.; Personal Care; Shopping; Travel. Rental under 5000 and Medical under 6000 nest the same way. A parent category can be posted to. Deductible items stay in 6000. The children's names are not settled.

Lead's calls on the architect's template questions (reversible by the Principal): the old Expenses root is kept unpostable as "Uncategorized expenses" and 5000 is created fresh; the state income tax refund is left out of the template; income tax payments are not categories and post to Suspense until the tax accounts exist; bond premium amortization sits under Income.

### @team-lead — 2026-12-09

Principal's decision 11, 2026-12-10: **placement.** Categories is not a page of its own: it is the General Ledger's Chart of accounts tab, the full tree of all five classes, with add and rename on the income and expense rows. This loop builds that tab without balances or register links; those, the Balance sheet map and Journal entries stay with the General Ledger screens issue and fill in the same page. Bank categories moves beside rules: a Rules page under Transactions, as its first section; the rule list itself is POLY-197.

Frozen set before this change: ruling c303192a, conditions 2fecd870, design fe9193f2.

### @team-lead — 2026-12-09

Principal's grant, 2026-12-10: "merge when it's done". The lead merges this loop's PR once the gate, the architect's and seceng's build reviews, the designer's comparison, the lead's browser check and green CI on the PR's head are all in. The grant covers this loop only. Any risk acceptance still goes to the Principal first.

### @team-lead — 2026-12-10

PR opened: https://github.com/richmosko/polycarpic/pull/216. Awaiting Validate.

### @team-lead — 2026-12-10

Validate passed; merging via PR #216. Closing.
