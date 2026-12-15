# POLY-63 security review (seceng) — b8229264

Scope: `git diff main...b8229264`. The product files are the reads in `packages/ledger/src/dashboard.ts` and `packages/posting/src/recent.ts`, the page load and page, `apps/web/src/lib/dashboard/**` and the root layout. Tests and fixtures were read for what they prove. Nothing here is a risk the Principal must accept.

Classes: **blocks**, **fix before merge**, **follow-up**. Count: 0 blocks, 0 fix before merge, 2 follow-ups.

## 1. Tenant session and entity filters

| Read | Session | Entity filter besides RLS |
|---|---|---|
| `netWorth` / `classSums` (dashboard.ts:70-111) | caller's `tx` | `l.entity_id` in the join; `firstPostingDate` filters `e.entity_id` |
| `netWorthSeries` (:121-147) | caller's `tx` | `l.entity_id` |
| `balanceSheet` (:165-192) | caller's `tx` | roots, children, lines and groups each filter `entity_id` |
| `accountGroups` (:214-244) and `natureTotals` | caller's `tx` | `a.entity_id`, the line subquery `l.entity_id` |
| `liabilityAccounts` (:264-288) | caller's `tx` | the tree, `a` and the line subquery each filter `entity_id` |
| `recentHandEntries` (:307-332) | caller's `tx` | `LIVE(entityId)` (`e.entity_id`), lines and accounts joined on entity |
| `recentActivity` (recent.ts:43-89) | caller's `tx` | `r.entity_id`, draft joined on entity; `entrySummaries` filters `e.entity_id` and `l.entity_id` |

The load (`+page.server.ts`) reads in one `withSession(handle)` and passes only `current`. That is the shell's `resolveEntity`, which returns an id from the caller's own unlocked list and nothing else, and the load also checks it against `switcher`. With row-level security off, no read returns another entity's rows for the id it was given: every query filters by that id. So the two outsider cases red under qa's RLS-off plant prove RLS is the layer that stops an outsider reading B, and the explicit filters are a second, separate layer.

`journal_entry` is joined on `e.id = l.entry_id` without `entity_id` in four places. The line side is already entity-filtered, so this widens nothing. Noted only.

**F1, follow-up: the explicit entity filters are not pinned for a caller who holds two entities.** Drop `l.entity_id = X` from, say, `liabilityAccounts` or `recentActivity`'s raw query, keep RLS on, and a caller who holds both Dash Full and Dash Home sees Full's cards or rows on Home's dashboard. This is wrong figures, not a leak: RLS still bounds the reach to entities the caller holds. qa's RLS-off plant cannot catch it, because the outsider holds nothing. The e2e case "Dash Home … its own account only" is the right fixture (the owner holds Full, Home and Other, each with posted entries), but it asserts only the net-worth figure and three account names. That covers `classSums` and `accountGroups`, not `balanceSheet`/Summary, `liabilityAccounts`, the series or Recent activity. Fix: in that case (or a db case with one user seated on two fed entities), also assert Home's Summary, the absence of Full's "Visa" and "Grocery Co.", and a flat series. Then plant a dropped filter in each read and show it red.

## 2. Seat rule

- No dashboard API route exists. The page never answers 403 or 404 for an entity. `resolveEntity` (shell-data.ts:19) picks from the caller's own list and never looks up the asked id, so an existing B, a deleted B and a random uuid take the same path and give the same wire. The load does no extra work for B, so timing does not tell them apart either. `bannerFor` reads the asked id against the caller's own offers and entities only (POLY-174, unchanged).
- A locked entity is left out of the list (`+layout.server.ts:21-27`), so it cannot become `current`.
- An error path cannot carry B: B never reaches a read. A read error is a 500, whatever the address.
- **Strictness of qa's page case** (`tests/db/dashboard-page.test.ts:68-78`): it is strict enough. The security assertions are that `current` is not B, and that the *whole* wire (layout plus page) carries no B canary and no B id. Those do not depend on which of the caller's entities was chosen. `toContain(current)` on the switcher is close to a tautology given `resolveEntity`, and the A-figure check is conditional, but the control cases (`:59-67`) prove the canaries would be caught. The e2e case (`dashboard.spec.ts:125-134`) adds status 200 and no "Page not found" for a viewer.
- The 404-not-403 rule from POLY-177 does not apply: this page answers no entity-scoped status. SECURITY now records the dashboard's rule (below).

## 3. What a viewer receives

The returned `dash` is: `entityId`, `canManage`, figures, series, the Accounts rows (`key`, `name`, `subtype`, `initial`, `book`, `to`), the Summary rows, and Recent activity rows (`key`, `name`, `category`, `amount`, `tone`, `href`). `entrySummaries` returns `actorId`, but `recentActivity` uses only `journalNumber` and line paths, and `activityView` keeps neither. The db case (`dashboard-page.test.ts:87-105`) reads the serialised page data and proves two things. First, the viewer's data equals the manager's apart from `canManage`. Second, it carries no member id or name and no actor-like key. `canManage` chooses only copy and the two "Go to" links, which lead to pages that check the role themselves. The e2e case proves a viewer gets no add, post, edit, remove or "Go to" control on Full, Empty or Zero. Pass.

## 4. Recent activity fields

From a bank row only `id`, `posted_date`, `amount`, `currency`, `payee` and the draft's `entry_id` are selected (recent.ts:47-55). `payee` passes through `payeeOf` (`cleanBankText`, as on Transactions). `raw_transaction.payload` is not selected, in line with the matrix row. No account number reaches the page at all: the Accounts card shows name, type and institution, with no last-4. Hand-entry descriptions are rendered as text; the dashboard has no `{@html}`. Pass.

## 5. Amounts and Refresh

Reads return decimal strings summed in SQL or as scaled bigints. The page formats strings. The only `Number()` is `seriesPaths` (view.ts:59-70), which is SVG geometry and never a figure shown. The percent is computed server-side in bigint. No figure comes from browser input: the load takes no amount, date or range from the address (`asOf` is the server's UTC date, and the range tabs switch between two series already sent). Refresh is `invalidateAll()`, a GET re-read under the same session with no write, and it shows for every role. Pass.

## 6. Fixtures with the hand-entry guards off

- `tests/db/dashboard-sheet.test.ts:69-74`: one hand line on the brokerage's marketable leg, with the guards re-armed in `finally`. No product path writes a securities line today. The marketable figures (300.00, and the brokerage listed in two groups) therefore rest on a state only this fixture makes. These are display conclusions, not security ones.
- **F2, follow-up: the e2e seed (`apps/web/tests/e2e/dashboard-fixtures.ts:68-83`) turns the guards off for every post, not for the one securities line.** That covers nine posts across Full, Home and Other: the openings, the three manual payments on checking, and the Home and Other openings. No security conclusion rests on them: the seat, viewer and no-actor cases would hold on any data. But a seed that skips the guards can make rows the product refuses, and the figures the e2e cases assert ($41,390.80, $7,000.00) would then not be reachable. Fix: arm the guards for everything but the `marketable` opening, as the db test does. A post the guards refuse then shows up as a seed failure.

## 7. SECURITY and the permission matrix

The matrix row `read-books` already covers this read for every role, and the tables it reads are covered by that row and the Transactions row. `permission-matrix.json` is unchanged. SECURITY §4.2.1's `read-books` row now states the dashboard's rule: the shell's resolved entity only, an explicit entity filter on each read besides RLS, no actor id in the page data, and an unheld `?entity=` drawing one of the caller's own entities with 200 and no entity-scoped status. Version 1.54.0. If POLY-223 bumps SECURITY on its own branch, the second to merge takes the next version.

**Verdict: b8229264 passes the security gate. Nothing blocks the merge and nothing must be fixed first; F1 and F2 are follow-ups.**

## Re-read at 8bd527e4

The product changes since b8229264 are display only: the chart's y-range padding (`view.ts`, SVG geometry, never a figure shown), muted ink for a $0.00 change, and the two empty-card sentences. They add no read, no data key and no control. F1 and F2 are closed by 341e7229 and 8f258852. In `tests/db/helpers/dashboard.ts`, w's members also hold X, and the e2e Home case refuses Full's groups, cards, Summary and rows. The e2e seed now arms the guards for every post but the securities line.

Both mutants qa found no test for are equivalent: neither can let another entity's rows in, so neither needs a test.
- **balanceSheet line filter** (dashboard.ts:178): without it, `s` sums lines of every visible entity by `account_id`, but it is joined only to `g.id`, which is the asked entity's own accounts. The composite foreign key `journal_line_account_fk` (`entity_id`, `account_id`) → `ledger_account` (0033:83) means a line names only an account of its own entity, so no other entity's line can join.
- **liabilityAccounts root filter** (:271): without it, the seed of `t` takes every visible entity's credit-card children, but the recursion step filters `k.entity_id`, and the final join keeps only rows with `a.entity_id = X AND a.id = t.id`. Another entity's account ids never pass that join.

**Verdict: 8bd527e4 passes the security gate unconditionally.**
