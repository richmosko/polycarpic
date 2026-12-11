---
id: POLY-210
title: Manual accounts anywhere
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-65]
assignee: null
estimate.cost_usd: "155.00"
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/218
created: 2026-12-09
updated: 2026-12-10
---

The Principal's requirement, 2026-12-10: the General Ledger is general. A manager adds an account by hand anywhere in the chart, in any class. Importing and custodial accounts are a convenience on top of the ledger, never a requirement: some banks have no aggregator. Examples given: a new loan, a bank account, cash in a safe, a boat, a vehicle, and virtual accounts such as payables and receivables. Runs as the next loop after POLY-65, ahead of POLY-63 (Principal, 2026-12-10). Tier proposed: Full (architect, seceng).

POLY-65 ships an interim guard that admits exactly three account shapes for the app role (ruling Addendum 6). That guard is replaced here, not widened: the guard for a general ledger refuses only what would break the books.

## Acceptance criteria

- [x] A manager adds an account under any branch of the chart from the Chart of accounts tab; a viewer cannot; non-members get 404. Proof: tests/db/account-routes.test.ts (manager 201 on POST; viewer, non-member and unknown entity each 404, both-entities twins), account-add.test.ts, account-tree.test.ts (`add` per row kind, viewer null); e2e apps/web/tests/e2e/accounts.spec.ts (manager adds under every branch; viewer sees no Add account or actions menu).
- [x] The database guard protects integrity (class and normal side, a valid tax tag where one applies, no tampering with an account a custodial record owns) and admits everything else. Each refusal has a test asserting SQLSTATE and message, and each guard a passing case. Proof: tests/db/account-guard-all.test.ts and account-guard-app.test.ts (R1-R6, P2-P7: SQLSTATE and message per refusal, a passing twin per guard), account-catalog.test.ts (policy and function pins), the 23-fault table (temp hand-off, F05/F06 shadowed and proved by the catalog pin).
- [x] The ruling says how a hand-added account relates to a custodial one: whether a manual bank account can later be linked to a feed, and how the same account is kept from existing twice. Proof: ruling §6 and the Principal's Q6 decision (comment of 2026-12-10: a hand-added custodial account links to a feed later with a start date; not built here); how the same account is kept from existing twice is in §6 (read there; no separate test of mine).
- [x] The ruling says how entries reach an account with no feed (manual journal entry, file import POLY-77), and files what is missing. Proof: the Principal's Q1 decision (comment of 2026-12-10): manual journal entries are their own Full loop straight after POLY-210; K11 (no manual-entry route here) is met in security-build-review.md; file import is POLY-77.
- [x] A manager can hide or remove an unused account; the ruling says what is allowed once entries exist. Move and renumber are ruled in or filed. Proof: tests/db/account-inactive.test.ts and account-inactive-race.test.ts (L1-L4, both race orders, C1 no deadlock), account-remove.test.ts (definer, delete policy, in_use), account-routes.test.ts l.138 and l.180; e2e accounts.spec.ts (Make inactive, Make active, Remove, the two refusal texts); the Principal's Q2 and Q3 decisions rule what is allowed once entries exist and file move and renumber.
- [x] Whether tax tags apply outside income and expenses is ruled. Proof: the Principal's Q4 decision (no tax tags outside income and expense; a tax wrapper is filed with POLY-66) and ruling §2 R3; tests/db/account-guard-all.test.ts (R3 tag refusals with a passing twin).
- [x] The PRD states the principle and the requirement (product-manager), and ARCH's layer order reflects it. Proof: docs/PRD (the manual-accounts requirement, product-manager), ARCH eight-layer order; tests/layers/layer-order.test.ts and the layers check pass in a clean clone.
- [x] The add, edit and remove states are designed first (ux-designer). Proof: DESIGN §5.21 and styled-screens/chart-of-accounts.html (ux-designer, first); e2e accounts.spec.ts asserts the drawn texts for the add, edit and remove states.

## Comments

### @team-lead — 2026-12-09

Principal's decisions, 2026-12-10.

1. Approved: this issue runs as the next loop after POLY-65, ahead of POLY-63. POLY-65's three-shape insert guard is an interim and is replaced here.
2. Approved: the layer order changes to eight layers, applied in this issue. L0 Platform, L1 Identity, L2 Reference data, L3 Books (ledger, securities), L4 Sources (import and adapters), L5 Posting, L6 Insight, L7 Delivery. The Principal's principle: everything is built on the General Ledger, which sits on the app infrastructure; import and aggregators supplement it from above and are never required.

The architect's read (branch at 39525fb8): the change is a relabelling. The ledger and securities import nothing from import; import already points at Books (`provider_account.custodial_account_id`); refdata depends on db alone and gets its own layer below Books because securities consumes it. To change: `layers.json` layer names and numbers; `tests/layers/auth-service.test.ts` (pins auth-app to layer 6); ARCH §2.1's diagram and its "Why import sits below the books" paragraph; the layer numbers in ARCH's roadmap table and the milestone files; a `process/DECISIONS.md` entry correcting kickoff §2.6's "lowest non-infrastructure layer" (the kickoff record is not edited); the PRD's statement of the principle.

### @team-lead — 2026-12-09

Condition from seceng's POLY-65 build review (process/cairn/reviews/POLY-65/security-build-review.md, last section, fbfa51b4): today the every-line posting trigger admits an untagged old child of 7990, while the app and the import check refuse it; no app path posts a non-imported line, so it is unreachable. This issue's ruling must refuse untagged accounts under the category groups at the database before any manual-entry route ships. The review file carries a staging count query (expected 0) to run first.

Also from the architect's POLY-65 build review (7963f24f): sibling-only name uniqueness lets the same category name exist under a group and under one of its categories; decide here whether adding one warns.

### @team-lead — 2026-12-10

From POLY-65's close: seceng's count query for untagged accounts under category groups has not been run on staging (the lead had no operator key loaded at merge, 2026-12-10). Run it before this loop's ruling. POLY-65's three-shape insert guard is the interim this issue replaces.

### @team-lead — 2026-12-10

Feature started. Branch: `feature/poly-210-manual-accounts-anywhere`. First stage is the inventory only (architect, read-only); the ruling waits for the Principal's decisions, the estimate, and the staging read-back of POLY-65's migration with seceng's count query.

### @team-lead — 2026-12-10

Principal's decision, 2026-12-10 (inventory Q1): manual journal entries are not built in POLY-210. They get their own Full loop straight after POLY-210, ahead of POLY-63. POLY-210 ships hand-added accounts that stay at zero until that loop lands; the lead files the issue with the other filed-not-built items.

### @team-lead — 2026-12-10

Principal's decision, 2026-12-10 (inventory Q2): remove an account only when nothing has ever used it; make inactive only at a zero balance for balance-sheet accounts (assets, liabilities, equity); an income or expense category may be made inactive at any time. The category exception is the lead's refinement of the architect's option (b); the architect confirms it in the ruling.

The Principal asked whether a closing-entries process would zero the income and expense accounts anyway. ARCH describes no closing entries to equity: "period close" (§4.5, POLY-113) is the tax true-up, and §3.2 l.611 leaves period locking as a later seam. The architect states in the ruling how the year's income and expense reach equity (computed on read, or posted), so the inactive rule is written against the actual design.

### @team-lead — 2026-12-10

Principal's decision, 2026-12-10 (inventory Q3): move and renumber are not built in POLY-210; the lead files them. In this loop a misplaced account is corrected by removing it (when unused) and adding it again.

### @team-lead — 2026-12-10

Principal's decision, 2026-12-10 (inventory Q4): no tax tags outside income and expense accounts. An account's tax status (IRA, Roth, HSA) is a tax wrapper on the custodial account, filed with POLY-66.

### @team-lead — 2026-12-10

Principal's decision, 2026-12-10 (inventory Q5): cash on hand counts in Allocation's Cash. A hand-added account may sit under a nature parent and carry that nature class with no custodial account. Boats, vehicles and real estate stay outside Allocation as personal-use property.

### @team-lead — 2026-12-10

Principal's decision, 2026-12-10 (inventory Q6): when a hand-added custodial account is linked to a feed, the manager picks a start date; rows the feed delivers from before it are kept but never offered for posting. Not built in POLY-210; the lead files it with the feed work.

### @team-lead — 2026-12-10

Principal's decision, 2026-12-10 (inventory Q7): a hand-added account's name is unique among its siblings only, with no warning for the same name elsewhere. The path shown with the name tells them apart.

### @team-lead — 2026-12-10

Principal's decision, 2026-12-10 (inventory Q8): the Chart's "Add account" is available everywhere and can create a custodial account too, in this form. Its first question is whether the account is held at a bank, brokerage or card issuer. Yes opens the existing custodial create dialog (the same component and the same route; the type places the ledger accounts). No lets the manager pick the parent and name the account. Adding from under Cash or the cards parent preselects yes, with no still available (cash on hand). One creation path for custodial accounts remains underneath. The form is the lead's, read from `apps/web/src/lib/custodial/NewAccountDialog.svelte` and `packages/ledger/src/custodial.ts`; the designer and the architect test it in the design and the ruling.

All eight inventory questions are now decided.

### @team-lead — 2026-12-10

Staging read-back of POLY-65's migration, 2026-12-10 17:05Z, by the lead over SSH with the Principal's go-ahead, read-only (`default_transaction_read_only=on`).
- Deploy log: 7a437711 (PR #216) `migrated` 09:21Z and `healthy` 09:22Z; 66725324 (PR #217) healthy 11:11Z. `polycarpic-ops status`: GREEN, ledger "4 entities verified".
- `drizzle.__drizzle_migrations`: 51 rows; the tree holds 51 files.
- `ledger_account`: 290 rows over 4 entities; 285 numbers are four digits and 5 are four digits with a sub-number (the custodial sub-accounts); none in the old form. 221 accounts carry a tax tag; `tax_tag` holds 20 rows.
- seceng's query (untagged children of `legacy_expenses`): 0. The architect's recursive query (untagged, non-system, non-custodial rows under any category group or `legacy_expenses`; inventory §10.3): 0.
- Limit of this check: staging holds 0 journal entries and 0 lines, so the renumbering ran over accounts only; "posted lines survive the renumber" rests on the tests, not on staging. 60 raw rows are unposted and none carries a bank category (they were imported before POLY-65).
The condition for starting the ruling is met.

### @team-lead — 2026-12-10

Principal's decisions, 2026-12-10, after seeing the built Chart on staging and the POLY-210 design:
- **Credit cards take both answers.** Under Credit cards the held-at question is asked as everywhere else: Yes (preselected there) makes a custodial account, No makes a plain hand-added liability. The ruling's refusal of a non-custodial child under Credit cards is withdrawn: it guards against a user's mistake, not against anything that breaks the books, and the requirement is that the guard protects integrity only. The help text says a card from an issuer is Yes even when it will be entered by hand.
- **The question reads** "Is it held at a bank, brokerage or other financial institution?" (the Principal's wording; "institution" is the key word).
- **On the General Ledger page the word is "account", never "category"**; account numbers are left-aligned. Transactions keeps "category" and says once that a category is an income or expense account.

### @architect — 2026-12-10

Ruling closed: read `process/cairn/reviews/POLY-210/ruling.md` @ 8a2db42c (seceng's K1–K12 @ f1dd6f29 folded in; design @ e2aaa1e3 in §9).

- Guard (§2): integrity for every inserter (class, normal side, tag under a group and only there, no child under a custodial sub-account or a closed system account, nature by place); the three-shape allow-list is gone. A hand-added liability under Credit cards is admitted (Principal, a6bd3d54).
- Postable (§3): one predicate in `postableAccounts`, `check_import_entry` P1 and `journal_line_12_postable`; hand-added liabilities, equity and cash on hand become postable; inactive and untagged-under-a-group accounts take no postings; reversals exempt. A rule on an unpostable account drops out before ranking.
- Inactive (§4): balance-sheet accounts at a zero balance over the account and its descendants, every date; income and expense at any time (income and expense never close to zero, §7); no active child; stamped by the server; serialised against postings by the entity's journal counter lock.
- Remove (§5): unused only, through the definer `app.remove_ledger_account`; the foreign keys refuse a used account.
- Add (§6): one Add account, the held-at question first; Yes opens the custodial dialog with types by place; tax authority not offered from the Chart.
- Equity (§7): retained earnings and net income computed on read; no closing entries.
- Routes (§8): `…/accounts` POST/PATCH/DELETE replace the categories writes; audit `account.*`.
- Layers (§11): relabelling only.
Tests: §10, red first (qa).

### @team-lead — 2026-12-10

Principal, 2026-12-10: a crypto wallet held by the owner is not custodial; it is like cash in a safe. An exchange such as Coinbase is a financial institution that holds the crypto, which is why the held-at question says "other financial institution". The custodial type labelled "Crypto wallet" is renamed "Crypto exchange"; a self-held wallet is a hand-added asset under the Alternative parent. Loan and mortgage custodial types are to be built before the production launch (noted on POLY-77).

### @team-lead — 2026-12-10

PR opened: https://github.com/richmosko/polycarpic/pull/218. Final gate green on 823fa16d (db 4121/0/1, e2e 363/0/0); architect approve, seceng pass, design sign-off. Awaiting CI and the Principal's word to merge.

### @team-lead — 2026-12-10

The Principal's decision, 2026-12-10: PR #218's CI `db` job was cancelled at its 15-minute cap (no test failed). Raise the cap to 25 minutes in this PR; splitting the job is filed on POLY-187. The lead's miss: the local suite time was not read against POLY-65's CI time (14:32) before the PR opened.

### @team-lead — 2026-12-10

Validate passed (architect approve, seceng pass, design sign-off; CI run 48642353397 green on 3c6d383d); merging via PR #218 on the Principal's word. Closing.

### @team-lead — 2026-12-10

Staging read-back after the merge (2026-12-10 23:48Z, over SSH, read-only): main build green on 8abe4745, deployed 23:46Z and healthy, 53 migrations (0051 and 0052 applied), 4 entities, 290 ledger accounts, 0 journal entries, `app.ledger_account_shape` present. Loop cost about $113 against a $155 estimate.
