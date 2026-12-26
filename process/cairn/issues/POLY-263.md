---
id: POLY-263
title: Picker and ledger screens: follow-ups
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: [ux]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/288
created: 2026-12-20
updated: 2026-12-26
---

Small screen faults seen at the POLY-262 design check (2026-12-20) that the loop did not cause and did not change, batched for a later Light loop. Source: `process/cairn/reviews/POLY-262/design-check.md` and the designer's reports.

## Acceptance criteria
- [x] The picker's search field carries a search icon. — apps/web/tests/e2e/picker-tree.spec.ts: POLY-263 the search field carries a search icon, and the typed text starts after it (desktop and phone)
- [x] In New journal entry, a match shows the same badge other pickers show (today the Dr/Cr badge stands where the tax treatment goes), or the difference is drawn and kept on purpose. — kept on purpose: docs/DESIGN/design-system-spec.md, "The picker's search field, its badge and the current choice"
- [x] A deep-linked journal row's highlight is one tint across the row on a phone. — apps/web/tests/e2e/gl.spec.ts: POLY-263 at 390: a deep-linked journal row is one tint across the row
- [x] Quick category shows the current category in its list, with its check. — apps/web/tests/e2e/correct-imported.spec.ts: POLY-263: Quick category lists the current category with its check, and choosing it asks nothing
- [ ] The drawings `chart-templates.html` and `account-move.html` show the tree picker the app uses. — deferred to POLY-289
- [ ] On a phone the chart's number column has one width for every row. — deferred to POLY-289

## Comments

### @team-lead — 2026-12-26

Worked on feature/poly-259-treatments-and-screens with POLY-259, one pull request. Plan on POLY-259.

### @team-lead — 2026-12-26

Criteria 5 and 6 are deferred to POLY-289. Both need the designer: redrawing two styled screens, and a phone fault this issue names without saying where it shows (on the built screen at 390px the number sits at one left edge on every row). Criterion 2 is met by its second branch: the Dr/Cr badge stays in New journal entry and the spec says why.

### @team-lead — 2026-12-26

Moved to its own branch, feature/poly-263-screen-follow-ups, and its own pull request: POLY-259 is held for a decision (its comment of today) and these four fixes do not depend on it. The commits are the same ones, picked from the first branch.

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/288. Closes when it merges.
