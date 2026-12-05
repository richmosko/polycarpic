---
id: POLY-108
title: Custodial accounts
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-107]
assignee: null
paths: [packages/ledger/**, packages/db/**, packages/tenancy/permission-matrix.json, apps/web/src/**, apps/web/tests/e2e/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, docs/ARCH/**, docs/SECURITY/**, docs/DESIGN/**, docs/INFRA/**, process/cairn/reviews/POLY-108/**, infra/ci/**, infra/drill.sh, infra/backup/**, scripts/layers/**]
labels: [ledger, db]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/197
created: 2026-11-08
updated: 2026-12-04
---

A custodial account (institution, account type, number mask, provider link) is its own record, and the ledger is organised by nature with a custodian sub-account under each nature class (Option C; ARCH §3.6; Principal 2026-11-06, 2026-11-07). Real estate and other no-custodian assets sit beside the nature classes, outside Allocation. Placed in M2 with the fake import (PM recommendation, adopted).

## Acceptance criteria

- [x] Creating a custodial account creates its ledger sub-accounts under the right nature classes, named institution plus type, with the mask added to both only when a second of the same type exists. — tests/db/custodial-service.test.ts: "createCustodialAccount: the exact sub-accounts per type (O6, item 5)" and "sibling masks (O6 naming, items 3 and 4) > a second checking at one institution: the new sub-account is masked AND the first is renamed"
- [x] A custodial's book value is the sum of its ledger accounts; its cash is its cash account. — tests/db/custodial-service.test.ts: "custodialSummary and natureTotals (items 6, 9, 10, 11) > lists one item per custodial, excluding tax authorities, with exact book, cash, market and unrealized strings"
- [x] Real estate is an asset account outside the nature classes; it counts in net worth and the balance sheet and never in Allocation. — tests/db/custodial-service.test.ts: "createOtherAsset: parent 1, nature and custodial null, asset, debit, numbered 1-NNN" and "natureTotals sums nature accounts only: cash, marketable; not the house, not the card"
- [x] The Custodial Accounts screen groups by Institution or Account type; a card account shows owed as negative. — apps/web/tests/e2e/custodial-accounts.spec.ts: "group by: Account type shows the type groups in the fixed order, the choice survives a reload, and a bad cookie gives Institution" and "the totals card: book and cash summed over assets, market and Unrealized dashes, the prices line, the owed line"
- [ ] The import adapter attaches each raw row to a custodial account through provider_account. — deferred to POLY-64
- [x] custodial_account table; partial unique index (custodial_account_id, nature_class); the per-entity seeded chart (four nature classes, Cash in Transit, Suspense, Opening Balance Equity, realized gains by holding period); tax authorities as custodials with no provider link. — tests/db/custodial-ledger.test.ts: "uniqueness and checks (S6 row 8) > the partial indexes carry the ruled names and WHERE clauses"; tests/db/custodial-seed.test.ts: "the seeded chart > a created entity holds all 15 rows, row for row, and nothing else"; tests/db/custodial-tables.test.ts: "the table (0035)"
- [x] custodial_account stores the account-number mask (last 4), never the full number; every read path, the viewer's included, shows only the mask (ARCH §2.4, §3.1, §6.1, from mosko-fintech 002). — tests/db/custodial-api.test.ts: "the canary as numberLast4 is 400 {\"code\":\"invalid\"}, leaves no row, and appears in no log line" and "a viewer reads the items with exactly the DTO keys, the mask and no longer number"; tests/db/custodial-tables.test.ts: "the mask check (S2, S6 row 1)"

## Comments

### @team-lead — 2026-12-04

Feature started. Branch: `feature/poly-108-custodial-accounts`.

### @team-lead — 2026-12-04

Principal's decisions, 2026-12-04. (1) Criterion 5 (raw rows attach through `provider_account`) is deferred to POLY-64, which carries the same criterion; `provider_account` and the import adapter are not built here, and no empty table is created for them. (2) Plan confirmed: architect's inventory against the merged ledger first, then seceng's conditions, then the architect's ruling; qa and builders start after the ruling. Not decided: the estimate (after the inventory), and anything the inventory finds already met or needing a decision.

### @team-lead — 2026-12-04

Principal's decision, 2026-12-04 (inventory O3): **A**. A custodial account is created through a command and API only (manager and up); the screen has no create control in this loop. The screen shows the list and an empty state the ux-designer draws first. The create dialog ("Manual account") arrives with POLY-64. Not decided: O4, P1, P2.

### @team-lead — 2026-12-04

Decisions, 2026-12-04.
- **Principal (inventory O4, DESIGN OQ-CA1): A.** All four figures stay. A custodial account holding only cash shows market value = book = cash and Unrealized 0.00; one holding anything else shows "—" for market value and Unrealized; a group or total that includes a "—" account shows "—"; the totals card carries the line that prices are not available yet. Candidate (b) is removed from DESIGN.
- **Team-lead (designer's points 2, 4, 5, under the loop's ordinary delegation):** the mask suffix on derived ledger account names follows ARCH's wording, "one institution holds two of a type" (criterion 1's "a second of the same type" is read that way); the empty state does not mention the API; with no market values, groups sort by book value.
- Not decided: whether the card always shows the mask when one is on file (designer's point 3), P1, P2.

### @team-lead — 2026-12-04

Principal's decision, 2026-12-04 (security-conditions P1): **A, accept.** The custodial account's name and institution stay free text; no digit-run rule in the database, the API or a form. The Principal was told that a full account number typed there is stored and shown to every member who can view the entity, viewers included, and that seceng and the lead recommended refusing runs of 7 or more digits. Not decided: P2, and whether the card always shows the mask.

### @team-lead — 2026-12-04

Principal's decision, 2026-12-04 (security-conditions P2): **B.** The mask is exactly 4 characters, digits and capital letters; lower-case input is accepted by the API and stored upper-cased (S2 as written). Not decided: whether the account card always shows the mask when one is on file (display only; the ruling proceeds without it).

### @team-lead — 2026-12-04

Principal's decision, 2026-12-04 (designer's point 3): **B.** The account card always shows the mask ("··4821") when one is on file. The "only when one institution holds two of a type" rule applies to the derived ledger account names alone. All of the Principal's questions for the ruling are now answered.

### @team-lead — 2026-12-04

Principal's decision (2026-12-04): accepted risk R-41 (full account numbers in free-text names) is re-evaluated when POLY-64 builds the create screen. seceng fills the "Re-evaluate by" cell in SECURITY §11.

### @team-lead — 2026-12-04

PR opened: https://github.com/richmosko/polycarpic/pull/197. Awaiting Validate.

### @team-lead — 2026-12-04

Validate passed; merging via PR #197 on the Principal's word. Closing. Criterion 5 stays deferred to POLY-64.
