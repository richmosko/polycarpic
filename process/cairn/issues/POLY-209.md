---
id: POLY-209
title: Chart templates and chooser
status: done
milestone: POLY-M2a
parent: null
blocked_by: [POLY-65, POLY-232]
assignee: null
estimate.cost_usd: "60.00"
labels: []
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/245
created: 2026-12-09
updated: 2026-12-15
---

Split from POLY-65 (Principal's decision 7, 2026-12-10). POLY-65 built the template mechanism and the Person template (also used for Household); Trust, Business and Holding get the bare groups.

Tier: Standard (screens and template rows behind guards already built; architect as the one reviewer, ux-designer first). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria

- [x] Trust and Corporation templates exist, with their category lists approved by the Principal before the build.
  Approval: the Principal's "Approve" of `process/cairn/reviews/POLY-209/template-rows.md` @ f78bc359. Proved by `tests/db/chart-templates-rows.test.ts` (template data equal to template-rows.md row for row, Trust 55 and Corporation 70, label rows) and `tests/db/chart-templates-catalog.test.ts`.
- [x] A template is chosen at entity setup, with the entity type's template preselected.
  Proved by `tests/db/chart-templates-rows.test.ts` (T2 per type, any type picks any template, recorded in `chart_template`), `tests/db/chart-copy-routes.test.ts` (the route body), and `apps/web/tests/e2e/chart-templates.spec.ts` (preselection per type with the Suggested badge; created toasts).
- [x] A manager can edit a template and save an entity's chart as a template (the Principal's expectation, 2026-12-10); scope ruled with the chart-editing issue.
  Ticked against the copy at setup, the Principal's pick of 2026-12-15; the template editor is deferred to POLY-233. Proved by `tests/db/chart-copy.test.ts` (T3 row for row, copy_row reasons, Addendum 8), `tests/db/chart-copy-routes.test.ts` (T4/W5 refusals, W6 log, Addendum 6), `tests/db/chart-copy-cap.test.ts` (500 rows in 1232 ms, gate 2 s) and `tests/db/chart-preview-routes.test.ts` (copy Preview).
- [x] The chooser and its states are designed first (ux-designer).
  `docs/DESIGN/styled-screens/chart-templates.html` and `design-system-spec.md` § Chart templates, drawn before the ruling; the texts are pinned verbatim by `apps/web/tests/e2e/chart-templates.spec.ts`.

## Comments

### @team-lead — 2026-12-15

The Principal's picks from POLY-232 (2026-12-15), source `process/cairn/reviews/POLY-232/template-options.md` @ 201d6018:
- **Trust: candidate C**, with two edits: rows 5215 "Fees charged to principal" and 5220 "Fees charged to income" are dropped (they overlap the trustee-fee children); the principal-receipts rows (4600 to 4620) move from income to Equity (next point).
- **Corporation: candidate C**, one list for Form 1120 and 1120-S (no separate S template). "Sales returns and allowances" ships as a contra income category (the contra toggle is on every class, see POLY-215).
- **Templates seed balance-sheet rows** (the Principal: "option 1"): a short set per type. Trust: "Distributions to beneficiaries" (contra) and "Contributions to principal" under Equity, the latter holding the principal-receipts rows. Corporation: capital stock, additional paid-in capital, shareholder distributions (contra), shareholder loans, fixed assets, accumulated depreciation (contra). "Retained earnings" and "Net income" are computed lines (POLY-206) and never template rows. This widens the template mechanism beyond income and expense rows; if the architect finds it reaches the account shape guard, the tier rises and the lead brings it to the Principal.
- The Principal on list length: "Let's not worry about the long selection list: that's a UX issue that can and should be fixed with drop downs." And rows that rely on a feature not yet built are included when that feature lands before production.
- Lead's calls: no category for federal tax paid by a trust (it sits in Prepaid tax). The product-manager's form lines were written from memory; they are checked against the current IRS instructions before the build.
- Open with the Principal: whether the 5000 group's label reads "Operating expenses" for a Corporation.
- Contra rows rely on POLY-215, which merges first.

### @team-lead — 2026-12-15

The Principal's pick, 2026-12-15, on the last open question: the 5000 group carries a per-type label, and a Corporation's reads "Operating expenses". Passed over: leaving today's label, and one neutral label for every entity type. If a per-type label needs a schema change or reaches the account shape guard, the tier rises and it comes back to the Principal.

### @team-lead — 2026-12-15

Feature started under the Principal's milestone grant of 2026-12-15, beside POLY-215. Branch: `feature/poly-209-chart-templates`. Tier Standard, architect the one reviewer. Order: the product-manager checks every form line against the current IRS instructions and writes the final lists; the designer draws the chooser; the architect writes the inventory (how templates are stored, whether a per-type group label or balance-sheet rows need a schema change, whether a user can remove unused template categories). The contra rows wait for POLY-215 to merge. If anything reaches the account shape guard the tier rises and it goes to the Principal. Estimate $30–50. STATE's pointer for this loop rides the POLY-215 branch.

### @team-lead — 2026-12-15

Lead's calls on the product-manager's questions (template-rows.md @ 24fdcc93), each shown to the Principal as a change from candidate C when the list goes for approval before the build:
- Q1 add Trust 4350 "Business income". Q2 `business` preselects Corporation; `holding` stays bare; any type may choose any template. Q3 no automatic seeding of existing entities. Q4 per-type labels for the 6000 and 7000 groups by the same mechanism as 5000. Q5 drop Corporation 6055 (a carryforward is a computation, not a transaction). Q6 keep 7150 as candidate C has it. Q7 4415 stays non-contra in all three templates. Q8 rename Trust 4560 "Federal income tax refund". Q9 loans to shareholders are not seeded. Q10 (an asset parent with no nature class) is the architect's.
- Unconfirmed form lines: the product-manager reads the form PDFs themselves (1041, 1120, 1120-S, 1125-A) and confirms or corrects each; what stays unconfirmed stays marked.
- Not decided: the architect's six inventory points (@ 8646673c), which wait for the designer's drawings; criterion 3's scope (edit a template, save a chart as a template) is the Principal's.

### @team-lead — 2026-12-15

The Principal's pick on criterion 3's scope, 2026-12-15 ("Option 2 with option 3 filed as its own issue post Poly-1.0"): this loop adds "start from another of my entities' charts" to the chooser at setup, copying that entity's active, non-system, non-custodial accounts through the existing Add-account path, so the placement rules apply unchanged and no schema or guard changes. The full version (user-owned templates with an editor) is filed as POLY-233 in milestone POLY-1.1. Passed over: leaving reuse out of this loop; building user-owned templates now (Full tier, reaches the shape guard). Criterion 3 is ticked against the copy feature, with the editor marked deferred to POLY-233. Estimate for this loop rises to $45–75.

### @team-lead — 2026-12-15

Lead's calls on the architect's six inventory points (inventory.md @ aa1cbfb6), 2026-12-15, each the architect's recommendation unless said:
1. New entities only; no backfill of live Trust or Business entities (passed over: a backfill in the migration).
2. `business` preselects Corporation for every classification; `holding` stays bare; the chooser lets any type pick any template.
3. The choice reaches `seed_chart` through an insert-only `entity.chart_template` column. It is a schema change on `entity`, so seceng reads that part of the ruling before the build (passed over: a transaction-local setting, which leaves no record of what was chosen).
4. Per-type group labels (5000, 6000, 7000) come from a template row carrying the base row's `system_key`; apply takes the name from it. Passed over: a label map in the app only.
5. `chart_template_account` takes POLY-215's contra column and rule; the contra rows and that part of the ruling wait for migration 0059 on main. This loop's migration is 0060.
6. The Principal's pick (previous comment): copy another of my entities' charts at setup; the editor is POLY-233.
Rows: template-rows.md @ 09d70eaf (Trust 55, Corporation 70), which the Principal approves before the build.
Not decided: the designer's open points, due with the drawings; the ruling starts after them.

### @team-lead — 2026-12-15

Lead's call on the copy's shape (inventory.md @ 45c45199), 2026-12-15: template, then copy on top, as the architect recommends. The target is seeded with the source's template, then the copy renames matches, adds the source's own rows with their numbers, and removes template rows the source no longer holds or holds inactive. Passed over: plain Add account per row, which renumbers every account. Condition: the account number is taken only on the copy's own server path; the public Add-account request body does not gain a number field in this loop (numbering by the user is POLY-212's to rule). If the architect finds that cannot hold, it comes back to me before the ruling. Cost about +$10–15, unmeasured. Not decided: the copy's row cap, to be measured.

### @team-lead — 2026-12-15

Lead's calls on the designer's seven points (design-open-points.md @ c6af1e65), 2026-12-15:
- 2. The chart gets Find plus disclosures: classes and groups open, accounts with accounts under them closed with a count, Expand all / Collapse all. Passed over: groups closed to start; Find only.
- 3. Group names follow the template (call 4 on the inventory points).
- 4. The field label is "Chart of accounts template", with a plain help line. Passed over: "Starting categories".
- 5. The product-manager writes the display name and a plain gloss for each of the 17 new tax tags, from the IRS wording.
- 6. The tax-classification names are the ones the app already shows; the product-manager checks the drawing against them.
- 7. The architect measures the copy's row cap; the refusal text takes the measured number.
- **1 is the Principal's** (they said the long list "should be fixed with drop downs"; the designer recommends one searchable picker with collapsible group headers over two drop-downs). Not decided; the ruling leaves the picker's shape open until then, and nothing else waits on it.
The ruling starts now against the drawings @ c6af1e65; its contra part still waits for migration 0059 on main.

### @team-lead — 2026-12-15

The Principal approved the two template lists on 2026-12-15 ("Approve", after a walkthrough of the groups and of every change from candidate C): template-rows.md @ f78bc359, Trust 55 rows and Corporation 70. The form lines still marked unconfirmed in that file are reference text and stay marked. Not decided: the picker's shape (design point 1), still with the Principal.

### @team-lead — 2026-12-15

The Principal's pick on design point 1, 2026-12-15 ("Option 1", after seeing both drawn): one searchable picker with collapsible group headers, as drawn (#picker, #picker-search). Passed over: two drop-downs, group then category, with no search. Nothing is open on the design side; the ruling closes its one open line and is then frozen.

### @team-lead — 2026-12-15

Ruling frozen at b1d51b94 (revision two); seceng's read is folded in (seceng-209-read.md). qa (POLY-209d) starts writing the reds now; they cannot run, and no builder starts, until POLY-215's migration 0059 is on main.

### @team-lead — 2026-12-15

POLY-215 merged 2026-12-16 (c868053c), so migration 0059 is on main and the build starts. POLY-209e (backend) and POLY-209f (frontend) are filed. Order: the designer merges main into this branch and renumbers DESIGN; then the builders start from that commit, backend publishing migration 0060 and the route shapes first; qa greens the db reds on it and times the 500-row copy (gate: at most 2 s); the architect reviews the build, including seceng's W6 and W7 reads.
Both builders run each touched package's own vitest and the whole web unit suite before a push: POLY-215's first CI run was red because neither did. Standing lists that a ruling tends to miss, to check before the first push: `packages/db/sql/definers.json`, the trigger map in `tests/db/ledger-numbering.test.ts`, the export pin in `packages/ledger/src/index.test.ts`, the pre-0058 builder in `tests/infra/backup/drill-sc7.test.ts`.

### @team-lead — 2026-12-15

PR opened: https://github.com/richmosko/polycarpic/pull/245. qa validate green at 822ab515; architect, seceng and designer pass. Awaiting CI.

### @team-lead — 2026-12-15

Validate passed (qa green at 822ab515; CI run 49721074843 green on every job at f55269e9a); merging via PR #245 on the Principal's POLY-M2a grant. Closing.

### @team-lead — 2026-12-15

Staging read back 2026-12-16 05:14Z, read-only, on the Principal's go-ahead: 6bcae467 deployed, migrated and healthy at 05:12Z; 61 migrations. Templates: Trust 55 rows, Corporation 73 (70 and its 3 group labels). The one live Trust was recorded as `bare`; the 3 Persons stay NULL. poly_app holds INSERT and SELECT on `entity.chart_template`, not UPDATE. RLS forced on entity and ledger_account; the founder trigger is enabled; 4 ledgers verified; 294 accounts, as before the migration. Nothing is owed on this issue.
