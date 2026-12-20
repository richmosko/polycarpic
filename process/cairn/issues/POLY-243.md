---
id: POLY-243
title: Chart of accounts: five top levels
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [ux, ledger, tax]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/267
created: 2026-12-16
updated: 2026-12-20
---

Requested by the Principal, 2026-12-17: the top level of the chart is too complicated. It should be Assets, Liabilities, Equity (Capital), Income and Expenses, with Investment Expenses, Deductible Expenses and Non-Deductible Expenses as accounts under Expenses.

Today the three expense groups are roots of their own (5000, 6000, 7000; ARCH's chart table). A category's tax treatment belongs to its group, and the group keys are used by the chart tables, templates, account move and contra rules (migrations 0049 to 0061) and by the pickers.

This touches the ledger's chart and tax treatment, so it is a Full loop with a migration, design first. It adds a level to every expense account, so it is best done before, or together with, the three indent and expansion issues filed the same day.

Decisions for the Principal at its start: the number the Expenses level gets, and whether 5000, 6000 and 7000 keep theirs; whether the level reads "Equity" or "Equity (Capital)"; and what the Corporation template shows, since it names the three groups differently (Operating expenses, Deductible contributions, Non-deductible expenses).

## Acceptance criteria
- [x] Every template and every existing entity shows exactly five top levels, with the three expense groups under Expenses.
  - Proved by: chart-reshape-migration K1/P5 (every existing entity), chart-reshape-catalog K8 (every template), chart-seed, chart-templates-rows T2, e2e five-top-levels.spec:26. See process/cairn/reviews/POLY-243/verdict-qa.md.
- [x] Each category keeps its tax treatment, its account number unless the Principal decides otherwise, and its posted entries; no posted entry or hash changes.
  - Proved by: chart-reshape-migration K1/P8 change counts and `untouched` (md5 of the journal and chain tables, per-account sums), K10, SC16; chart-migration full chain.
- [x] The group rules still hold one level down: where a category may be added or moved, and which tax tags are allowed.
  - Proved by: chart-reshape-guards SC14 (R3, R4, M6, K5 numbering, P7), SC15 a-d, SC13.1-5; e2e five-top-levels.spec:52 (no Add account under Expenses).
- [x] Balances and totals read the same before and after on every screen, with a total for Expenses.
  - Proved by: chart-reshape-migration `untouched` (per-account sums unchanged across 0067), chart-reshape-reads K9 Expenses total, e2e five-top-levels.spec:42.
- [x] Pickers, the balance sheet map, exports and drawings follow the new shape.
  - Proved by: chart-reshape-reads K9 (five path readers), e2e chart-templates.spec:323-334 and transactions.spec EXPENSES (picker caption and paths), gl.spec map, export suites green; drawings by the design check, not a test.

## Comments

### @team-lead — 2026-12-19

Feature started. Branch: `feature/poly-243-five-top-levels`. Full loop under the Principal's grant (2026-12-19): the lead makes the loop's decisions and records them, except the three decisions named in this issue, the migration (shown to the Principal before it is built) and any risk that needs accepting. The merge waits for the Principal's word after an executive summary.

Order: architect and ux-designer prepare the three decisions (options, mechanics, a recommendation each); the Principal decides one at a time; then the ruling, seceng's conditions, qa's tests first, the build, Validate. POLY-239 to POLY-242 follow as their own loop on the new shape and are out of scope here.

### @team-lead — 2026-12-19

Decision 1 (the Principal, 2026-12-19): option A. A new Expenses root takes 5000; the investment expense group moves to 5010; 6000, 7000 and every category keep their numbers. Decisions 2 (Equity name) and 3 (Corporation and short group names) are still open.

### @team-lead — 2026-12-19

Decision 2 (the Principal, 2026-12-19): option A. The 3000 top level stays "Equity" everywhere in this loop. Per-entity-type names are filed as POLY-257. Decision 3 (names under Expenses) is still open.

### @team-lead — 2026-12-19

Decision 3 (the Principal, 2026-12-19): option B. Person, Trust, base and bare templates take the short names "Investment expenses", "Deductible expenses", "Non-deductible expenses"; Corporation keeps "Operating expenses", "Deductible contributions", "Non-deductible expenses". Existing entities are renamed only where a row still carries the old seeded name. All three decisions are in: A / A / B.

### @team-lead — 2026-12-19

The Principal approved building migration 0067 as laid out in reviews/POLY-243/ruling.md (5f476651f) and security-ruling.md (a06165672), 2026-12-19. R1 (rollback after deploy) is accepted by the Principal with two conditions: staging runs it first and its P1-P11 checks are read as passing; a fresh backup is taken right before any production deploy. No reverse migration is written now. R3 was heard (no acceptance needed while SC1-SC7 hold). R4 and R5 are recorded as accepted under the plan and Decision 1A. R6 is open: the staging count of `5000-` numbers waits on the operator key; P2 stays a hard refusal.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/267. Closes when it merges. Verdicts green at 4657237f9 (qa, architect, seceng); full CI run 50600326886 green. Before deploy: reviews/POLY-243/preflight.sql read on staging. Follow-ups: POLY-257, POLY-258, POLY-259.

### @team-lead — 2026-12-20

Staging, 2026-12-20. Pre-flight (`reviews/POLY-243/preflight.sql`, read-only, as postgres) at 16:2xZ before the merge: every refusal check 0, system-data counts as expected, 7 live entities, 21 group rows to rename; R6 closed for staging. Merged as f882f2752; main build green; staging migrated 16:40Z, healthy 16:41Z, STATUS GREEN, 68 migrations. Read back: 7 entities each with five roots, Expenses at 5000, investment group at 5010, 21 groups under Expenses with the short names, 13 triggers all ALWAYS, FORCE RLS on, no p0067 object left, poly_journal holds no CREATE on app, 7 chart.reshaped events. R1's first condition is met; the second (a fresh backup right before any production deploy) stands.
