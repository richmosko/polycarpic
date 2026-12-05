# POLY-108 inventory (architect)

Read against `feature/poly-108-custodial-accounts` at e7b2820f. Each claim cites the file it was read in. Claims tagged `(unmeasured)` were not checked against a run. This is an inventory only. The ruling comes after seceng's conditions.

## 1. Acceptance criteria against the tree

| # | Criterion | State | Evidence |
|---|---|---|---|
| 1 | Creating a custodial creates its sub-accounts under the right nature classes, named institution + type, mask on both only when a second of the type exists | **open** | No `custodial_account` table in any migration (`packages/db/migrations/`, last is 0034). `ledger_account` has no `nature_class` or `custodial_account_id` (`0033_ledger_tables.sql:57-74`). `packages/ledger/src/index.ts` exports posting and balances only (lines 134, 147, 165, 197). It has no create path. |
| 2 | Book = sum of its ledger accounts; cash = its cash account | **part-met** | `balances(tx, entityId, asOf)` gives the per-account sum (`index.ts:197-205`). Nothing groups those sums by custodial, because the link column is missing. |
| 3 | Real estate is an asset account outside the nature classes; counts in net worth and the balance sheet, never Allocation | **open** | It needs `nature_class` null with `custodial_account_id` null (ARCH §3.6). Neither column exists. No net-worth or balance-sheet read exists yet (the Dashboard and Reports DTOs are not built). In this loop, the testable part is the column shape plus a parent outside the four classes. |
| 4 | Screen groups by Institution or Account type; a card shows owed as negative | **open** | `apps/web/src/routes/custodial-accounts/+page.svelte` is five lines: `<EmptyState title="Custodial Accounts" />`. It has no `+page.server.ts`. |
| 5 | Raw rows attach through `provider_account` | deferred to POLY-64 (Principal 2026-12-04) | — |
| 6 | `custodial_account` table; partial unique (custodial_account_id, nature_class); per-entity seed (four natures, CIT, Suspense, OBE, realized gains by holding period); tax authorities as custodials with no provider link | **open** | No table, index or seed exists. The only per-entity creation trigger is `entity_90_journal_counter` (`0034_ledger_rules.sql:133-141, 272-274`). It is the pattern the seed follows, together with its backfill (`0034:290-296`). |
| 7 | Mask (last 4) stored, never the full number; every read path, the viewer's included, shows only the mask | **open** | No column exists. SECURITY C-34 covers adapter payloads only (`docs/SECURITY/index.html:1247`). No row covers the custodial record. |

Count: met 0, part-met 1, open 5 (5 deferred).

**Pieces POLY-107 left to this issue** (`process/cairn/reviews/POLY-107/arch-ruling.md:14, 31`). None is built:

- `ledger_account.nature_class`: absent (`0033:57-74`).
- `ledger_account.custodial_account_id`, with a composite FK `(entity_id, custodial_account_id)` to `custodial_account(entity_id, id)`, following the house pattern (`0033:83-85`): absent.
- Default tax-treatment tag (ARCH §3.1 row `ledger_account`, `docs/ARCH/index.html:264`): absent. No tag vocabulary exists anywhere in the tree.
- Per-entity seed, with a backfill for live entities as R11 did for the counter: absent.
- The "class and currency freeze after first posting" guard: absent.
- Widening poly_app's UPDATE grant: it is still `(name, parent_id)` (`0034:20`), with the manager+ policy at `0034:27-28`.

**Found while reading.** `journal_line.currency` is not checked against `ledger_account.currency`: no trigger in 0034 compares them (grep of `currency` in 0034 hits only grants and the mirror check). So a currency "freeze" changes nothing a posting can see.

## 2. What the design docs already fix, and where they disagree

**Fixed and consistent.**
- Chart by nature: four classes under Assets, with a custodian sub-account per class held (ARCH §3.6 :868; PRD :143; DESIGN spec :603).
- Naming is institution + type, with the mask appended to both siblings in the same transaction (ARCH :869; DESIGN index :529).
- Real estate has a null nature class and no custodial (ARCH :870).
- One-to-many, with a partial unique index; a card is one liability with a null nature class (ARCH :871).
- A tax authority is a custodial with no provider link (ARCH :872).
- Book = sum, cash = the cash account (ARCH :879-880).
- The screen layout: totals card, Institution/Account-type tabs (Institution is the default, persisted per user), group headers, cards resting collapsed, and a card showing owed as negative with "—" for cash and Unrealized (DESIGN index :415-418).
- Viewers see no actions (styled screen, header comment).

**Disagreements.**

| # | Between | What | Recommendation |
|---|---|---|---|
| D1 | ARCH §2.4 :178 vs issue milestone | §2.4 puts Custodial Accounts at **M3** (lots M4); the issue is M2 | ARCH edit: M2 for the list (book, cash); M3 for reconciliation; M4 for lots and market |
| D2 | ARCH §2.4 :178 vs criterion 2 | `CustodialAccountList` is owned by "posting + import". Book and cash are ledger figures, and neither package exists in this loop | `CustodialAccountList` → **ledger** (book, cash); `ReconciliationStatus` and link health stay with posting + import |
| D3 | ARCH §3.1 :267 vs §3.6 :869 and the styled screen | The §3.1 columns are institution, type, mask, currency, provider link. §3.6 says the custodial "keeps its own name, which the user may edit freely", and the cards show "Primary Checking" and "Visa — Bank Y" | Add a `name` column (user-editable). ARCH §3.1 edit |
| D4 | ARCH §3.1 :264 vs criterion 6 | The ARCH seed also lists "the per-jurisdiction tax accounts listed in §4.5". The criterion does not | Seed no tax accounts here. The tax issue creates them per jurisdiction. See O6 |
| D5 | ARCH :264 "mutable until first posting" vs `0034:20` | The merge granted (name, parent_id) only | See O1 |
| D6 | SECURITY §4.2.1 :509, :519 and `permission-matrix.json:162-165` vs ARCH | SECURITY says `linked_account`; ARCH says `provider_account`. The matrix has no row for creating or editing a `custodial_account`, and `read-books` (`permission-matrix.json:10-18`) does not list it | Seceng's call: a `custodial_account` cell in read-books and in chart-rules-edit. The `linked_account` rename waits for POLY-64 |
| D7 | DESIGN styled screen vs ARCH :869 and DESIGN index :529 | The dialog draws the mask as `•••1234`; ARCH and the GL spec draw it as `··4821` | One glyph. ux-designer picks. Cosmetic |
| D8 | ARCH §3.1 vs the tree | No base currency on `entity` (no `currency` column in migrations 0000–0032). PRD :89 defers multi-currency | Seed and custodial currency are fixed at `'USD'`, under the existing `^[A-Z]{3}$` check (unmeasured against the PRD's intent beyond :89) |

**Every drawn state of the styled screen** (`docs/DESIGN/styled-screens/custodial-accounts.html`), each mapped to a route and a data source:

| Drawn state | Source this loop | Buildable here? |
|---|---|---|
| Totals card: market, book, cash, Unrealized; "Assets only. Owed on credit cards …, net …"; price date | book and cash from `ledger.balances` grouped by `custodial_account_id`; market and Unrealized need prices and lots (POLY-67, M4) | book, cash and owed: yes. Market, Unrealized and price date: no (O4) |
| Group-by tabs, Institution (default) / Account type, persisted per user | `+page.server.ts` load; the persistence store is not chosen | yes (O5) |
| Group header: count and summed market, book, cash | same as the totals card | partly (O4) |
| Card header: name, institution, link-health badge, reconciliation badge | name and institution from `custodial_account`; the badges need `provider_connection` and `provider_account` (POLY-64) | name: yes. Badges: no |
| Card figures row; a card shows owed as negative with "—" for cash and Unrealized | ledger balance of the liability account, sign flipped for display | yes (criterion 4) |
| Chevron details: reconciliation vs GL, staged drafts link | `reported_balance` and `draft` (POLY-64) | no |
| Lots sub-card per security | `lot` (POLY-67, M4) | no |
| "Grouped by Account type" header reference | same load | yes |
| Provider-item dialog ("Add a custodial account": Aggregator / Manual / Import file, discovered-account mapping, token refresh, unlink) | `provider_connection` (POLY-64) | no. The "Manual account" path is O3 |
| Empty entity (no custodials) and viewer (no actions) | — | **not drawn.** Needs ux-designer (O3) |

Route today: `apps/web/src/routes/custodial-accounts/+page.svelte` only, which renders the shell `EmptyState` (`apps/web/src/lib/shell/EmptyState.svelte`). The route needs a `+page.server.ts` that reads through `withSession` (pattern: `apps/web/src/routes/entities/+page.server.ts`), plus a command route under `apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/` if O3 lands on a UI or API create.

## 3. Who builds what (proposal)

| Sub-issue | Owner | Work | `paths` |
|---|---|---|---|
| a | backend-lead | Migration 0035 (table, columns, index, grants and policies, seed trigger with backfill, guards), plus a `packages/ledger` module (`createCustodialAccount`, `custodialSummary`) and its unit test | `packages/db/migrations/**`, `packages/db/src/schema*.ts`, `packages/ledger/**`, `layers.json` (only if a new reserved literal or definer name is added) |
| b | frontend-lead | `custodial-accounts/+page.server.ts`, `+page.svelte`, components under `apps/web/src/lib/custodial/`, and the create route if O3 adds one | `apps/web/src/routes/custodial-accounts/**`, `apps/web/src/lib/custodial/**`, `apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/**` |
| c | qa-engineer | db tests, e2e specs and fixtures, DB_AREAS entry | `tests/db/custodial-*.test.ts`, `tests/db/pgtap/**` (if a catalog pin moves), `apps/web/tests/e2e/custodial-*.ts`, `infra/ci/changes.mjs`, `tests/ci/db-areas.test.ts` |
| docs | architect, seceng, ux-designer | ARCH §2.4, §3.1, §3.6, §11; SECURITY §4.2.1, matrix rows; DESIGN empty state | `docs/ARCH/**`, `docs/SECURITY/**`, `packages/tenancy/permission-matrix.json`, `docs/DESIGN/**` |

`packages/tenancy/permission-matrix.json` is **not** in POLY-108's `paths` today. Add it at filing if D6 lands.

**Standing guards the build will meet:**
- Layers: `node scripts/layers/check.mjs` plus generated ESLint. web may import `ledger` (`layers.json` web.allow). ledger may import only `db` and `tenancy`.
- Migration scan: `pnpm --filter @poly/db check-migrations`, inside `pnpm lint`.
- RLS battery and catalog: `tests/db/battery.test.ts` and the `tests/db/pgtap/` catalog. A new table needs FORCE RLS, the TRUNCATE trigger, and no PUBLIC grants.
- Journal-SQL placement: **not built**. It is POLY-189 U5. Today only review stands between raw journal SQL and `apps/web`.
- e2e: `apps/web/tests/e2e/tokens.ts` (tokens), `handle-cookie.spec.ts` (set-cookie), `node infra/ci/check-bidi.mjs`, and the leg budget in `infra/ci/budgets.json` (e2eLeg cap 600 s, fail at 80%).

## 4. Open points

| # | Owner | Point | Recommendation |
|---|---|---|---|
| O1 | architect, with seceng's concurrence | Widen UPDATE to class, currency, normal_side, plus a "freeze after first posting" trigger? An FK check takes FOR KEY SHARE and a non-key UPDATE takes FOR NO KEY UPDATE, so they do not conflict, and a concurrent first posting races the trigger's "no lines yet" read (unmeasured) | **Do not widen.** class, normal_side, currency, nature_class and custodial_account_id are set at INSERT and never updated. A wrong account gets a new account. That removes the guard and the race. ARCH §3.1 then says "name and parent only, from creation" |
| O2 | architect, with seceng | parent_id stays updatable. A manager could move a custodian sub-account out of its nature class, or under another custodial's | Trigger: an account with a non-null `nature_class` or `custodial_account_id` keeps its parent. Refuse with seceng's SQLSTATE |
| O3 | Principal (ux-designer drafts) | How does a user create a custodial before POLY-64? DESIGN draws creation only inside the provider-item dialog | **Command and API only** (`POST /api/v1/entities/{id}/custodial-accounts`, manager+), with no dialog this loop. The screen shows the list and an empty state that ux-designer drafts first. A UI create waits for POLY-64's dialog, "Manual account" tab |
| O4 | Principal (ux-designer drafts) | Market and Unrealized have no prices before POLY-67 | Cash-only custodial: market = book = cash (exact, no price needed). Any custodial with a non-cash nature balance: "—" for market and Unrealized, and the totals card says prices are not yet available |
| O5 | architect | Where the per-user group-by choice persists | Use the mechanism `sidebar:state` uses (`apps/web/src/lib/shell/sidebar-state.ts`), not a new table (unmeasured whether it is a cookie) |
| O6 | architect | Which sub-accounts creation makes, by type (criterion 1 vs §3.6 "posting creates a missing sub-account") | checking, savings → Cash. brokerage, retirement → Cash, with the others made by posting on first need. credit card → one liability, null nature. crypto → Alternative. tax authority → none (the tax issue makes prepaid and refund accounts). Fixed type list from DESIGN's groups plus `tax_authority` |
| O7 | architect | Account numbering for the seed and sub-accounts (`number` 1–20 chars, unique per entity, `0033:61,68`) | A fixed seed scheme (1000 Assets … 1100–1400 the natures, 1500 CIT …), with sub-accounts as `<nature>-<n>` allocated under the entity's lock |
| O8 | architect | Default tax-treatment tag: no vocabulary exists | A nullable text column with a CHECK over a small enum, seeded null except on the realized-gain accounts (`st_gain`, `lt_gain`). Defer the vocabulary to the tax issue if seceng agrees |
| O9 | seceng | Mask shape: what the CHECK admits (`^[0-9]{4}$`, or alphanumeric, or 2–4 characters) and whether the API refuses input over 4 characters or truncates | **Refuse, never truncate.** A full number typed in must not be silently cut and then logged. CHECK `^[0-9A-Za-z]{4}$` |
| O10 | seceng | Matrix rows for `custodial_account` (D6), plus whether create is chart-edit (manager+) or its own row with an `audit_event` | Fold it into `chart-rules-edit` and `read-books`. No audit_event until a provider link exists |
| O11 | architect | `journal_line.currency` is not tied to the account's currency (§1) | Out of scope here. Add it to POLY-189 |

**POLY-189 items cheaper in this loop.**
- **U5, the journal-SQL lint**: yes. This loop adds the first web route that reads ledger data. Fencing `journal_line` and `journal_entry` SQL to `packages/ledger` now costs one `reservedLiterals`-style rule plus its test, about 0.5 day (unmeasured). After the Dashboard and GL screens land it costs a sweep.
- **F4, the `index.test.ts` stub**: yes, trivially. The new module gives the package entry a real test.
- **No** to the rest: U2 is a posting-trigger decision, the poly_app timeouts are a pool setting, the ARCH :348 text is separate, F5 belongs to ux, and the POLY-114 carry is separate.

## 5. Size estimate (unmeasured unless cited)

- **Migrations:** 1 (0035; or 2, tables then rules, as POLY-107 did).
- **Tables:** 1 new (`custodial_account`). Columns added to 1 (`ledger_account`: `nature_class`, `custodial_account_id`, `tax_tag`).
- **Triggers:** 1 seed trigger (AFTER INSERT ON entity) plus backfill; 1 parent-lock trigger (O2); the custodial table's TRUNCATE trigger and purge-DELETE pair, matching `ledger_account`. Under O1 there is no freeze trigger.
- **New test files:** about 4 db tests (`custodial-tables`, `custodial-seed`, `custodial-create`, `custodial-matrix`), 1 ledger unit test, 1 or 2 web unit tests.
- **e2e:** 1 spec (`custodial-accounts.spec.ts`: group-by, the card showing owed, viewer, empty).
- **Effort:** 4–5 builder-days across backend and frontend, about 3 days with them in parallel.
- **CI budgets:**
  - db job: 8 m 08 s against its 15 m timeout on the last full POLY-107 dispatch (run 47306724790, `ci.yml:585`). That leaves room.
  - e2e legs: 2 m 38 s and 4 m 04 s per job, against a 600 s step cap.
  - **deploy-real: 12 m 31 s against a 15 m timeout (83%).** A new migration triggers it (`infra/ci/changes.mjs:90`), so it will run, and it is the job closest to its cap.
  - The backup job (13 m 56 s) is not triggered by a migration alone (`changes.mjs:81`).
