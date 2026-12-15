---
id: POLY-63
title: Per-entity financial-health dashboard
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-62, POLY-191, POLY-107, POLY-133]
assignee: null
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/233
created: 2026-09-27
updated: 2026-12-14
---

PRD §4 Story 2. Depends on the entity/membership schema and on the GL existing enough to show balances. Source: docs/PRD/index.html

## Acceptance criteria

- [x] A parent with its own accounts shows the ordinary dashboard for those accounts only; the consolidated view is POLY-118 (POLY-1.1).
- [x] The dashboard shows the current entity's net worth at book value (assets minus liabilities, posted entries dated today or earlier, UTC), equal to the ledger's own sum.
- [x] The 1-month change shows the signed amount and the percent against the same read a month earlier; the percent is omitted when the earlier figure is 0. The 1 month and 1 year tabs draw the net-worth series for that range: a point a day for 1 month, a point a month for 1 year.
- [x] Accounts are grouped by nature class (cash, fixed income, marketable, alternative), with credit cards as a fifth group, each with its book total and each custodial account's name, institution, type and book balance. No market value or price label appears (POLY-M4).
- [x] Summary lists asset groups and liability groups with totals from the same read, with segment widths in proportion.
- [x] Recent activity lists the latest posted transactions, newest first, with payee or description, category and signed amount, each linking to its entry on Transactions for the same entity.
- [x] Pending tax liability and Asset allocation render their empty-state cards.
- [x] Seed-less: an entity with no accounts, and an entity with accounts and no posted entries, each render without error, as the designer's frames draw them.
- [x] A viewer sees the same figures as a manager, no actor ids and no write control. A member of entity A asking for `?entity=<B>` sees A's dashboard and no figure of B; no route of this loop answers 403 for an entity the caller holds no seat on.
- [x] The per-entity dashboard renders in under 2 s of server time on Persona 1 imported and posted over 12 months, on CI hardware (PRD NFR). This is the guard for deferring the per-line running balance (ARCH §6.1); a miss reopens that row. — CI — CI db (1), run 49472808453 on 981d966c: `[POLY-63 criterion 10] rows=650 warm=167ms runs=136,139,137,133,134ms median=136ms max=139ms limit=2000ms`.
- [x] The More menu on the dashboard holds Refresh, which re-reads the page.
- [x] The standing guards are green: layers, the journal-SQL lint, tokens, no set-cookie, no console errors. — CI run 49472808453 on 981d966c: lint (tests/layers 1305 passed; eslint packages apps scripts/layers clean), unit (src/tokens.test.ts 8 passed), db (web-server.test.ts 34 and session-handle-signin.test.ts 13 passed, set-cookie), e2e (shell-signed-in console errors, both chromium shards pass), guard pass.

## Comments

### @architect — 2026-10-02

Scope addition (team-lead ruling, 2026-10-02): header Search folds into this issue. It searches accounts (name and number) and payees and memos on posted entries and pending drafts, using Postgres full-text (tsvector) inside withTenant, so results are RLS-filtered with no separate index. SearchResults are grouped by kind. Viewers get masked numbers and no raw payloads. Report views join the results when POLY-73 lands (M5). Source: ARCH §2.4 @ 82d671c.

### @architect — 2026-11-08

Decomposition 2026-11-08: a parent entity holding its own accounts gets this ordinary dashboard from the first slice; consolidation is POLY-118. Blocked by the ledger core POLY-107.

### @team-lead — 2026-12-01

From POLY-177 and POLY-178 (PR #182, 2026-12-02). (1) Built screenshots for two drawn shell states wait for the first page that has them: the drill-down back link and the open "More actions" menu (the control shows only when a page passes actions; no page does yet). (2) From seceng's review (`process/cairn/reviews/POLY-177/security-review.md`): the not-found page renders the same for a 403 and a 404, but the status codes differ, so a page that hides another entity's data must answer 404, never 403. This issue builds the first page of an entity's data.

### @team-lead — 2026-12-14

Feature started. Branch: `feature/poly-63-entity-dashboard`. Tier: Standard (reviewer: seceng, since this is the first page of an entity's data), confirmed by the Principal 2026-12-14. Runs beside POLY-223 under the Principal's self-merge grant for POLY-M2 (`process/DECISIONS.md`, on POLY-223's branch until it merges).

Scope set by the lead at the start: the drawn dashboard (`docs/DESIGN/styled-screens/dashboard.html`) shows securities at end-of-day prices, which do not exist until POLY-M4. This loop builds the page on ledger balances from posted entries, at book value; price-dependent figures wait for POLY-M4a. Header search (the architect's comment of 2026-10-02) stays in this loop if the inventory shows it is small, and is otherwise split into its own issue in POLY-M2a. The acceptance criteria are completed from the inventory before qa's first test.

### @team-lead — 2026-12-14

The lead's plan, which stands in for the ruling (Standard tier). It rests on the builder's inventory, `process/cairn/reviews/POLY-63/inventory.md` @ c9fa6d61; the acceptance criteria above are completed from its §5.

Decided by the lead under the Principal's grant:
1. Header search is split out of this loop. It has no drawn surface, needs a migration (no full-text index exists) and ARCH's sentence on what a viewer sees disagrees with the comment of 2026-10-02. It is filed as its own issue in POLY-M2a after this loop merges.
2. No dashboard API route is built. The page cannot answer 404 for another entity because the shell resolves an unheld `?entity=` to one of the caller's own (ARCH §2.4), so the seat rule is tested as: entity A's member asking for B sees A and no figure of B.
3. Cut from this loop and filed as follow-ups: the per-account sparklines and the per-account "last fed" time. The account logo is the institution's initial. No skeleton, since one server load renders the first paint; the designer confirms this in the frames.
4. The 2-second test runs on Persona 1 over 12 months.
5. If the 2-second test misses, the index fix is a migration and waits for POLY-223's migration to merge first.

Not decided here: what a viewer sees in search (the split issue); anything that needs security prices (POLY-M4a).

Who builds what is the inventory's §6: the reads in `packages/ledger/src/dashboard.ts` and `packages/posting/src/recent.ts` (backend-lead, POLY-63b); the page, cards, chart and More menu in web (frontend-lead, POLY-63a); the two seed-less frames and the book-value frame first (ux-designer, POLY-63e).

### @ux-designer — 2026-12-14

Frames for the build: `docs/DESIGN/styled-screens/dashboard.html` #book, #no-accounts, #no-entries (each with -viewer); rules and exact words in DESIGN § 5.2 (`#dashboard-book`, `#dashboard-seedless`), DESIGN 0.51.0.

On the lead's four points, all upheld:
1. Per-account sparklines left out: the hero chart already carries the trend, and a series per account adds a read per account against the 2 s budget.
2. Per-account "last fed" left out: Custodial Accounts carries feed state; a freshness line beside a book balance would read as a price date.
3. Logo is the institution's initial in the `--secondary` circle.
4. No skeleton: one server load renders every figure in the first paint; § 5.2 now says so and keeps skeletons for parts that arrive after it.

Design calls the criteria do not cover (the builder follows the frames):
- A fifth group, Credit cards, closes the Accounts card, so a card-only entity still lists its account (criterion 4 names four classes).
- Group 1-month change is not drawn (not in the criteria).
- The 1-month change line is hidden when both figures are $0.00; 1 year draws a point a week.
- Summary assets add Other assets (no nature class); liabilities are the chart's top-level liability groups; a $0.00 group is left out.
- Recent activity shows five rows; a row links `?posted=<id>` (imported) or `?entry=<id>` (by hand).
- Seed-less ways on: Go to Custodial Accounts (no accounts), Go to Transactions (no entries), manager only; viewers get text.

### @team-lead — 2026-12-14

Two picks after the frames @ 2771ec25. (1) The 1-year series is a point a month (13 points), as the read contract pins it (`contract.md` @ def79763); DESIGN § 5.2's "a point a week" is changed by the designer to match. Month-end points are what a book-value figure has to show, and the contract was agreed first. (2) Criterion 4 now names the fifth group, Credit cards, which the designer added so that an entity with only a card still lists it. The other design calls in the designer's comment stand as drawn.

### @qa-engineer — 2026-12-14

QA verdict: pass on 8bd527e4 — read process/cairn/reviews/POLY-63/qa-verdict.md. Ticked C1–C9 and C11. Tests: C1 dashboard.spec (Dash Home); C2 dashboard-reads; C3 dashboard-reads, dashboard-sheet, view.test; C4 dashboard-sheet, compose.test; C5 dashboard-sheet, compose.test; C6 dashboard-recent; C7 and C8 dashboard.spec; C9 dashboard-page and the seat cases; C11 dashboard.spec. C10 (dashboard-timing) and C12 are left to CI. Whole e2e suite 467/467.

### @team-lead — 2026-12-14

PR opened: https://github.com/richmosko/polycarpic/pull/233. qa verdict pass and seceng unconditional on 8bd527e4; criteria 10 and 12 are proven by the PR's CI run; the lead's browser walk comes before merge.

### @team-lead — 2026-12-14

Validate passed (qa verdict and seceng on 981d966c, CI green on ff8b3a07, lead's browser walk as viewer on ff8b3a07); merging via PR #233. Closing. Follow-up held for the post-merge docs PR: Recent activity leaves out a hand entry on a hand-added account.
