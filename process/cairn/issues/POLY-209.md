---
id: POLY-209
title: Chart templates and chooser
status: in-progress
milestone: POLY-M2a
parent: null
blocked_by: [POLY-65, POLY-232]
assignee: null
estimate.cost_usd: "40.00"
labels: []
priority: P2
pr: null
created: 2026-12-09
updated: 2026-12-15
---

Split from POLY-65 (Principal's decision 7, 2026-12-10). POLY-65 built the template mechanism and the Person template (also used for Household); Trust, Business and Holding get the bare groups.

Tier: Standard (screens and template rows behind guards already built; architect as the one reviewer, ux-designer first). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria

- [ ] Trust and Corporation templates exist, with their category lists approved by the Principal before the build.
- [ ] A template is chosen at entity setup, with the entity type's template preselected.
- [ ] A manager can edit a template and save an entity's chart as a template (the Principal's expectation, 2026-12-10); scope ruled with the chart-editing issue.
- [ ] The chooser and its states are designed first (ux-designer).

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
