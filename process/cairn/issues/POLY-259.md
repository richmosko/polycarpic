---
id: POLY-259
title: Tax treatments offered across entity types
status: in-progress
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P3
pr: null
created: 2026-12-19
updated: 2026-12-26
---

Add account offers every tax treatment in a group's list whatever the entity type, so a Trust's investment expense group offers Corporation treatments such as Advertising. The list should offer only the treatments that fit the entity's type.

## Acceptance criteria
- [x] Add account offers only the tax treatments that fit the entity's type. — tests/db/account-tree.test.ts: the treatments a chart offers fit the entity (POLY-259)

## Comments

### @team-lead — 2026-12-19

Found at the POLY-243 design check (2026-12-20), same on main. Under a Trust's investment expense group the Add account treatment list offers Corporation treatments such as Advertising and Amortization. Cause: `tagsFor` offers every treatment in the group's tax-tag list, whatever the entity type. Shots: frontend-243's temp/poly-243-built (shot 05).

### @team-lead — 2026-12-26

Plan (work-issue, second POLY-280 pilot issue; POLY-263 rides the same branch and pull request).

Premise checked: `tagsFor` (apps/web/src/lib/accounts/view.ts) filters by group only, and `chartTree` (packages/ledger/src/chart.ts) returns every row of `tax_tag`.

POLY-259, one criterion: Add account offers only the treatments that fit the entity's type. Proof: a database test on `chartTree` (a Trust is not offered `advertising`; a Corporation is; a treatment an account already carries stays offered; an entity on the bare template is offered every treatment).

Decisions, each a default:
1. "Fits the type" is read from the chart templates already approved: a treatment fits when the entity's template or the base template has a row carrying it. No new table and no migration; a later explicit map can replace the rule without changing stored rows.
2. A treatment one of the entity's own accounts carries is always offered, so nothing in use disappears from a list.
3. A template with no treatment rows (bare, used by Holding) offers every treatment, as today. Otherwise it could add no category.
4. The write check is unchanged (the treatment must belong to the group). The list is a help to the user, not a boundary.

POLY-263, six criteria, each proved by a unit or page test named when ticked. Decision: in New journal entry the Dr/Cr badge stays, on purpose (the list holds every account, most with no treatment, and a journal line needs the side), and the spec says so: the criterion's second branch.

POLY-257 is not on this branch: it needs a migration that renames stored rows and the Principal's choice of names, so it gets its own pull request.

Files: packages/ledger/src/chart.ts, tests/db/account-tree.test.ts, apps/web/src/lib/accounts/, apps/web/src/lib/transactions/QuickCategory.svelte, apps/web/src/lib/journal/, docs/DESIGN/. Expected risk: high (packages/ledger, and the two Gotchas lines under .claude/). Estimate: 90 minutes, about $15.
