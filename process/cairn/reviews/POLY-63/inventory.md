# POLY-63 inventory (frontend-lead, 2026-12-14)

Walked against the tree at `dcb4edfe` (branch `feature/poly-63-entity-dashboard`). Nothing built in this stage.
Sources: `docs/DESIGN/styled-screens/dashboard.html`, DESIGN §5.2 (flows/dashboard-glance-flow.md), ARCH §2.4 (Dashboard, Search and Entity selector rows) and §6.1 (running-balance deferral), `process/cairn/reviews/POLY-177/security-review.md`.

Today `apps/web/src/routes/dashboard/` is the offer banner plus `<EmptyState title="Dashboard" />`; its load reads `mySecondStep`, `listMyOffers`, `listMyEntities` only. The banners stay as built.

## 1. Dashboard: every card, figure, control and state

Key: **E** = a read exists (function, file); **M** = missing read (what it must return); **M4** = cannot exist before POLY-M4 (needs prices or lots); **L** = later milestone by ARCH/DESIGN.

| # | Drawn element | Source | Notes |
|---|---|---|---|
| 1 | Net worth figure (hero) | **M** `netWorth(tx, entityId, asOf)` in ledger: assets minus liabilities at book, as a decimal string | `balances()` (`packages/ledger/src/index.ts:116`) sums per account but carries no class; `chartTree()` (`chart.ts:274`) has class but no balances. Join belongs in ledger (journal-SQL lint keeps it there), not in web. Book value only, labelled so (lead's scope note). |
| 2 | 1-month change ▲ $ and % on the hero | **M** same read at `asOf − 1 month`; delta and % computed in ledger as decimals | Two calls of #1, or one read returning both. |
| 3 | 1 month / 1 year tabs | **M** series read (#4) at two ranges | Control is local state; data is #4. |
| 4 | Net-worth area chart | **M** `NetWorthSeries` (ARCH §2.4 names it): daily (1 month) or weekly/monthly (1 year) points of book net worth | Cumulative sum per date over `journal_line` ⋈ `journal_entry` by `posting_date`. Needs a chart component; none in `packages/ui` today. |
| 5 | Account groups (Cash / Fixed income / Marketable / Alternative) with group totals | **E** `natureTotals()` `packages/ledger/src/custodial.ts:264` (book by nature class) and `custodialSummary()` `custodial.ts:217` (per custodial book/cash) | Grouping custodial accounts by nature class needs a per-account nature split; `custodialSummary` gives book total and cash only. A brokerage holding cash and securities splits across groups in the drawing. **M** (small): per custodial × nature book. Market value is **M4** (`market` null when non-cash). |
| 6 | Group delta ▲ 1mo per group | **M** #5 at `asOf − 1 month` | Same shape as #2. |
| 7 | Account row: name, subtype "Brokerage · Custodian X" | **E** `custodialSummary` (name, institution, accountType) | |
| 8 | Account row balance | **E** `custodialSummary.book` | Book; "EOD price" label is **M4**. |
| 9 | Account row sparkline | **M** per-account series (as #4, per custodial) | Recommend deferring: noise for a book-value view; propose as a scope cut. |
| 10 | Freshness "16 hours ago" / "EOD price" | Partial **E**: last import batch per connection, `packages/import/src/list.ts:63` (`finished_at`); **M** per custodial account | Connection → provider account → custodial mapping exists (feeds); a per-custodial "last fed" read is missing. "EOD price" is **M4**. Manual accounts: no freshness (say "By hand"). |
| 11 | Account logo | none | Drawn as a placeholder circle; no logo source exists. Use institution initial or nothing. |
| 12 | Summary: Assets segmented bar + legend (Real estate, Marketable, Fixed income, Cash, Alternative) | **E** `natureTotals` for the four nature classes; **M** non-custodial assets (Real estate is absent by construction, `custodial.ts:263`) | Needs "other assets" by category group, e.g. from `createOtherAsset` accounts. Folds into #1's read if it returns per-group totals. |
| 13 | Summary: Liabilities bar (Income tax payable, Credit cards) | **M** liability totals by category group | Same read as #1/#12 (class + group totals). |
| 14 | Recent activity (payee — category, signed amount) | Partial **E**: `reviewList()` `packages/posting/src/list.ts:338` returns the latest 100 posted rows, but it is the Transactions read (counts, For review rows, trails) — too heavy here | **M** `recentActivity(tx, entityId, limit)` in posting or ledger: latest N posted transactions (date, payee or description, category name, signed amount on the custodial leg, entry id for the drill link). Viewer: no actor. |
| 15 | Pending tax liability card | **L** (tax at POLY-1.0) | Empty-state card, link to `/tax`. Static. |
| 16 | Asset allocation card | **M4** | Empty-state card. Static. |
| 17 | Parent selected (reference): gross/economic | **L** POLY-118 / POLY-1.1 | Not built here (criterion 1). |
| 18 | Every number clickable to its source (DESIGN §5.2) | Routes exist: account register is ARCH "General Ledger: account register page" (M2) — no route today; Custodial Accounts and Transactions `?posted=` exist | Account row → `/custodial-accounts`; activity row → `/transactions?posted=<id>`; net worth / group → `/general-ledger`. Register link waits for its page. |
| 19 | "More" menu: Refresh | **E** shell `more` snippet (`TopBar.svelte`), built for General Ledger (`lib/export/ExportMoreMenu.svelte`, layout line 66 gates it on `/general-ledger`) | Refresh = `invalidateAll()`; no server read. Needs a dashboard branch in the layout's `more` gate. |
| 20 | Skeleton matching the layout (DESIGN §5.2) | none | SSR load renders data in the first paint; a skeleton only applies with streamed promises. Propose: no streaming, so no skeleton (one load, under 2 s). Decision needed (below). |
| 21 | Banners (invitation, offer, waiting, joined, role-now) | **E** built (POLY-174) | Unchanged. |

**Seed-less states (no drawn screen for either; ux-designer needed):**
- Entity with no accounts: `custodialSummary` → `[]`, `natureTotals` → four zero rows. Page shows net worth $0.00 with no change, an empty account card with a "Add an account" way on (Custodial Accounts, manager+; a viewer gets text only), Summary bars hidden, Recent activity "No posted transactions yet."
- Accounts, no posted entries: rows exist, every book `0.0000`; groups and rows show $0.00, chart is a flat line or hidden, no delta (division by zero guarded: % omitted when the base is 0), Recent activity empty with a way on to Transactions › For review.
- No entity usable (every entity locked): already handled by the root layout (set-up prompt).

## 2. Header search

| Need | State |
|---|---|
| A drawn surface | **None.** DESIGN dropped search from the top row (`design-system-spec.md:318-320`: "proposed via a keyboard shortcut, plus a Search… entry in the more menu"; "no specific key combination chosen yet"); `general-ledger` §: "no search surface is drawn". No results screen, no grouping drawn, no empty/no-match/viewer states. |
| ARCH milestone | ARCH §2.4 Search row says **M3** (accounts and entries), report views M5 — the issue's 2026-10-02 comment folds it into this M2 issue. |
| Account name/number | Data exists: `ledger_account.name`, `.number`; custodial `name`, `institution`, `number_mask` (DB holds only 4 chars, `^[0-9A-Z]{4}$`, `0035_custodial_tables.sql:14` — "masked" is structural). |
| Payee / memo on posted entries | `raw_transaction.payee` (imported), `journal_entry.description`, `journal_line.memo` exist. |
| Pending drafts | draft lines' memo; raw rows' payee (`status = 'unposted'`). |
| Full-text index | **None.** No `tsvector`, GIN or `pg_trgm` in any migration. The only indexes on these tables are `journal_line_account_idx (entity_id, account_id)` and `raw_transaction_batch_idx (entity_id, batch_id)`. ARCH's design (tsvector on payee, memo, account name) **needs a migration** — the migration lane is POLY-223's. An unindexed `ILIKE` inside `withSession` would work at household scale (unmeasured) but is not ARCH's design. |
| Read | **M** a search service in apps/web over ledger + posting (ARCH) — in practice reads in `packages/ledger` (journal SQL lint) and `packages/posting` (raw rows), composed in web. |
| Viewer rule | **Conflict:** ARCH §2.4 reads "Viewers see results *without* masked numbers or raw payloads"; the issue comment reads "Viewers get masked numbers and no raw payloads". Needs the architect to say which. |
| Journal ID as a key | DESIGN: an exact Journal ID resolves to the entry row (`/general-ledger#je-…`). |

**Answer: split search out.** It needs a design pass (no surface drawn), a migration in the other loop's lane, an ARCH wording fix, and reads in two packages — larger than the dashboard itself. Proposed new issue in POLY-M2a: "Header search", blocked by a ux-designer frame and its migration.

## 3. Shell states that wait for this page

- **Open "More actions" menu:** no longer waits — built and shot on General Ledger by POLY-110 (`ExportMoreMenu`, `export.spec.ts`, `shell.spec.ts`). The dashboard's own item (Refresh) is a second user; the layout's `more` gate (`+layout.svelte:66`) must become per-path. Built shot of the dashboard's open menu comes with this page.
- **Drill-down back link** (`.crumb-back`, `design-system-spec.md:413`; `phone-shell.html#drill-down`): **still not built** (no `crumb-back` in `apps/web/src`). The dashboard is a top-level page and has no drill-down; its first page is the account register (ARCH, M2, unbuilt). **It does not come with this issue** — recommend moving the note to the register's issue.

## 4. Standing guards this page meets

- Layers lint: `scripts/layers/check.mjs` (root `pnpm lint`), tests `tests/layers/layer-order.test.ts`, `structure.test.ts`, `relative-structure.test.ts`.
- Journal SQL only in ledger: eslint `poly/journal-sql-in-ledger` (`eslint.config.js:23`), `tests/layers/journal-sql.test.ts` — no `journal_entry`/`journal_line` text in web or posting.
- Browser code never imports a package root with server code: `tests/layers/poly-191-server-only.test.ts`.
- Tokens: `apps/web/src/tokens.test.ts` (app.css is the one colour-literal file); chart colours must be `--chart-1..4`, `--positive`, `--warning`.
- No console in app source: eslint `poly/no-console` (`eslint.config.js:28`).
- No `set-cookie` and `no-store` on signed-in pages: `apps/web/tests/e2e/shell.spec.ts` (headersArray), POLY-177 S2.3.
- CSP console violations: `apps/web/tests/e2e/shell-signed-in.spec.ts:37`.
- Whole web unit suite if a timer or request is added in browser code (my memory: whole-source guards).
- OpenAPI: `apps/web/openapi/openapi.json` — only if an `/api/v1` route is added.

## 5. Proposed acceptance criteria (each testable)

1. (kept) A parent with its own accounts shows the ordinary dashboard for those accounts only (POLY-1.1 is POLY-118). — e2e on a Household fixture.
2. The dashboard shows the current entity's net worth at book (assets minus liabilities, posted entries dated today or earlier, UTC), equal to the ledger's own sum. — db test on the read + e2e figure.
3. The 1-month change shows the signed amount and percent against the same read a month earlier; the percent is omitted when the earlier figure is 0. — unit + db.
4. Accounts are grouped by nature class (cash, fixed income, marketable, alternative) with each group's book total and each custodial account's name, institution · type and book balance; no market value or price label appears (POLY-M4). — db + e2e.
5. Summary lists asset groups and liability groups with totals from the same read; segment widths are proportional. — unit.
6. Recent activity lists the latest posted transactions (at most N, newest first) with payee or description, category and signed amount, each linking to `/transactions?posted=…` on the same entity. — db + e2e.
7. Pending tax liability and Asset allocation render the empty-state card. — e2e.
8. Seed-less: an entity with no accounts, and an entity with accounts and no posted entries, each render without error with $0.00 figures and their empty copy. — e2e, two fixtures, built shots by name.
9. A viewer sees the same figures as a manager, no actor ids, and no write control; a member of entity A asking `?entity=<B>` sees A's dashboard and no figure of B. — e2e + db (RLS).
10. **404** (see decision below): `GET /api/v1/entities/{id}/dashboard` (if built) answers 404 `not_found` for a malformed id, an unknown entity and an entity the caller holds no seat on, never 403. — route test.
11. The page renders in under 2 s server time on Persona 1 imported and posted over 12 months (range to be fixed by the lead) on CI hardware. — timed db/e2e test; a miss reopens ARCH §6.1's running-balance row.
12. The More menu on the dashboard holds Refresh, which re-reads the page. — e2e.
13. Standing guards green: layers, journal-SQL lint, tokens, no set-cookie, no CSP console errors.

## 6. Who builds what

| Work | Files | Builder |
|---|---|---|
| Net worth / class-group totals at a date, and the 1-month pair | `packages/ledger/src/dashboard.ts` (new) + export in `index.ts`; db test `tests/db/dashboard-reads.test.ts` | backend-lead |
| Net-worth series (1 month daily, 1 year monthly) | same file | backend-lead |
| Per custodial × nature book (account groups) | `packages/ledger/src/custodial.ts` or `dashboard.ts` | backend-lead |
| Recent activity (latest N posted) | `packages/posting/src/recent.ts` (new; payee lives on raw rows) + export | backend-lead |
| Per-custodial last-fed time (optional) | `packages/import/src/list.ts` or ledger feeds | backend-lead |
| `/api/v1/entities/[id]/dashboard` (only if criterion 10 keeps an API) | `apps/web/src/routes/api/v1/entities/[id]/dashboard/+server.ts`, `openapi.json` | backend-lead |
| Page load (one `withSession`, current entity from `parent()`) | `apps/web/src/routes/dashboard/+page.server.ts` | frontend-lead |
| Page and cards | `apps/web/src/routes/dashboard/+page.svelte`; `apps/web/src/lib/dashboard/{NetWorthHero,AccountGroups,SummaryCard,RecentActivity,PendingCard}.svelte`, `view.ts` (+ `view.test.ts`) | frontend-lead |
| Area chart (SVG, tokens only, no library) | `apps/web/src/lib/dashboard/AreaChart.svelte` | frontend-lead |
| Dashboard More menu (Refresh) | `apps/web/src/lib/dashboard/DashboardMoreMenu.svelte`, `apps/web/src/routes/+layout.svelte` (gate) | frontend-lead |
| Seed-less states, built shots | — | ux-designer frames first, then frontend-lead |

**Size:** dashboard alone, with sparklines and per-account freshness cut: backend ~1 day (3 reads + db tests), web ~1.5 days (page, 6 components, chart, more menu, e2e fixtures), plus qa and review — a Standard loop of medium size. Search adds a design pass, a migration in the other lane and two package reads: at least as large again. **Split search.**

## Decisions needed

1. **404 seat rule.** The page never answers 404 for a foreign entity: `shell-data.ts` resolves an unheld `?entity=` to one of the caller's own entities (ARCH §2.4 Entity selector: "a typed id … opens on a usable entity"). So "404 for an entity the user has no seat on" only applies to an `/api/v1` read. Either the dashboard gets an API route (and criterion 10 tests it), or the criterion becomes criterion 9's fallback test.
2. **Search split** into its own POLY-M2a issue (recommended).
3. **ARCH vs issue on viewer masking** for search — architect to settle in the split issue.
4. **Seed-less screens** are not drawn: ux-designer frame before the build (user-facing pages go design-first).
5. **Scope cuts proposed:** account sparklines, per-account freshness, account logos, skeleton (SSR first paint).
6. **Persona range for the 2 s test** (Persona 1 generates any range; one month is too small to test the §6.1 guard).
7. **Index for §6.1:** ARCH assumes `(entity_id, account_id, posting_date)`; the tree has `(entity_id, account_id)` on `journal_line` and `posting_date` lives on `journal_entry`. If the 2 s test misses, the fix is a migration — POLY-223's lane.
