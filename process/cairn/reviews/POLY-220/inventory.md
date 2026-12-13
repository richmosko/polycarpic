# POLY-220 inventory: what computes the feed start or locks a custodial account (architect)

Tree at `6a56ddc6`. Each row is marked **stays**, **changes** or **new**. Not a ruling: the shapes in §8 are what the ruling will choose between. The open points are in `open-points.md` in this folder.

Terms. A custodial account's **locked account** is a card's one liability account, or the `nature_class = 'cash'` sub-account of a checking, savings or brokerage account (the `locked` CTE of `check_import_entry`). The **feed start** (industry term: the import cut-over date) is the first date a feed's transactions count from. The **feed end** is the last such date. A **covered range** is the dates from one feed start through its feed end.

## 0. What the tree shows

1. **The feed start is computed in six places**, two in SQL and four in TypeScript. Each one reads `min(raw_transaction.posted_date)` over the provider accounts *now* mapped to the custodial account (§1). All six change to read a stored date.
2. **A custodial account is locked for being custodial** by the hand predicate's clause `custodial_account_id IS NULL`. Eight copies (§2): L3, M1, L4/O1's and L5/A1's `v_hand`, `accountFacts.ok`, `entryAccounts` `takes`. The F1 and F2 rules then refuse an opening or an adjustment on an account with no raw row (`no_imports`). So a never-fed custodial account takes no hand entry of any kind.
3. **The "link" in criterion 2 is the map, not the connection link.** A provider account reaches a custodial account through `PATCH …/provider-accounts/{pa}` (`mapAccount`, a plain `poly_app` UPDATE of `custodial_account_id`). It needs manager and has **no step-up** (SECURITY §4.2.1 map row). The step-up path (POLY-205) is `POST …/connections`. It creates provider accounts with `custodial_account_id` NULL and maps none. So the feed start is picked at the map, a route with no step-up today. This goes to the Principal (open point P2).
4. **Nothing in the database ends a feed.** An unmap sets `custodial_account_id` NULL and `tracked` false (the page sends `tracked: custodialAccountId !== null`, `connections/api.ts:40`). That stops ingest (`ingest.ts:49` reads `tracked`). A connection unlink (0046) moves `provider_connection.state` and leaves the mapping alone. Neither records a date. Today an unmap makes the account's raw rows stop counting: the feed start moves later or disappears (R-47, both directions).
5. **No posting gate reads a date against the feed.** A raw row of any date posts once mapped. The only date guard is R10 (`check_import_opening`, on or before an opening). Q6's "kept but never offered" is new in every layer.
6. **R-47's mechanism is the map route alone.** `poly_app` holds `UPDATE (custodial_account_id, tracked)` on `provider_account` (`0038:62`; no later REVOKE, grep at this sha). No guard reads the dates. This loop closes R-47 there.

## 1. Where the feed start is computed (all **changes**: read the stored date)

| # | Where | What it does now |
|---|---|---|
| 1.1 | `0054:440–445` `check_manual_entry` F2 | `min(posted_date)` over the custodial's mapped provider accounts; NULL refuses |
| 1.2 | `0054:466–476` `check_manual_entry` F1 | the same read, plus `v_first` (earliest live non-opening line). F1's `v_first` clause **stays** |
| 1.3 | `packages/ledger/src/manual.ts:148` `feedStartOf`; used at `:156` (`checkFeed`, opening) and `:250` (`writeAdjustment`) | the same read, in TS; `no_imports` and `before_feed` |
| 1.4 | `packages/ledger/src/chart.ts:331` (`chartTree`, feeds map) → `:352` `feedStart`, `:368` `canOpen`, `:369` `canAdjust` | the same read; `canOpen` and `canAdjust` need a feed start |
| 1.5 | `packages/ledger/src/custodial.ts:406` (`linkedInfo`) → `:455` `canAdjust`, `:458` `feedStart` | the same read, for the Custodial Accounts card |
| 1.6 | `packages/ledger/src/manual-reads.ts:204` (the Posted read of an adjustment's or opening's custodial) | the same read, for the correction dialogs' floors |

## 2. Where a custodial account is locked (the hand predicate)

| # | Where | Now | Mark |
|---|---|---|---|
| 2.1 | `0054:317` `check_manual_line` L3 (`manual` line) | `custodial_account_id IS NULL AND …` | **changes**: or the locked account, dated outside every covered range |
| 2.2 | `0054:416` `check_manual_entry` M1 | the same at commit | **changes**, with 2.1 (dates are read at M1 only, since L3 runs before the entry's lines are all there; L3 keeps the account clause) |
| 2.3 | `0054:326–340` L5, `0054:427–434` A1 (`adjustment`) | locked + (3200 or hand predicate) | **stays** in shape. The `v_hand` copy inside each follows 2.1 only if the offset may be another unfed locked account. My lean: no, the offset stays non-custodial (open point A3) |
| 2.4 | `0054:348–358` L4, `0054:449–459` O1 (`opening`) | hand predicate or locked account | **stays** |
| 2.5 | `manual.ts:111` `accountFacts.ok`; `:125` `refuseLine(… allowLocked)` | `custodial_account_id IS NULL` | **changes**: `manual` admits a locked account, with a date check in step 5 (a new `LedgerInputError` code, e.g. `inside_feed`) |
| 2.6 | `manual-reads.ts:64–87` `entryAccounts` `takes = 'custodial'` | every custodial sub-account is `custodial` | **changes**: a locked account is `yes` with its covered ranges (the page needs them for the date check); other custodial sub-accounts stay `custodial` |
| 2.7 | `reads.ts:63` `postableAccounts` (imports' other lines, G2, `chart.ts:303` `canEnter`) | `custodial_account_id IS NULL` | **stays**: an import's manager line still never names a custodial account (POLY-71 owns transfers) |
| 2.8 | `0052:156` `check_import_entry`, the custodial rule and P1 | locked account of a custodial the rows touch only | **stays**, plus one clause, §5.3 |
| 2.9 | `0054:231` `journal_line_postable` (`_12`) | no custodial lock | **stays** |
| 2.10 | G7 / securities sub-accounts (`nature_class IN ('fixed_income','marketable')`) | out of every hand path | **stays** |

The parity rule (POLY-211: L3, M1 and `accountFacts` held equal, pinned by the `prosrc` pin in `tests/db/helpers/manual.ts:92` and the reads tests) carries over. Its third copy gains a date term that L3 cannot hold, so the pin's wording changes.

## 3. The rules that read the feed start (POLY-216)

| Rule | Where | Mark |
|---|---|---|
| F1 opening on a locked account: before feed start, before any live non-opening line, `no_imports` with no feed | `0054:461–477`; `manual.ts:155–165` | **changes**: "no feed start" is no longer a refusal; an unfed account takes an opening like a hand-kept account, with the `v_first` clause kept. With a feed: before the **first** covered range |
| F2 adjustment on or after feed start; `no_imports` with no feed | `0054:436–445`; `manual.ts:249–252` | **changes**: dated inside a covered range (open point A1: an ended range too?). With no range, an unfed account's balance is fixed by a `manual` entry against 3200 or any hand account. Whether `adjustment` is offered there too is open point A2 |
| R10 an import dated on or before a live opening is refused | `0054:495–529` `check_import_opening`; `review-reads.ts:29` `openingsBefore`; `list.ts:133,197`; `refusals.ts` `before_opening` | **stays**. With §5.3 it is depth: every covered range starts after the opening |
| R16 correction of an adjustment re-runs F2 | `manual.ts` `correctManualEntry` | **changes** with F2 |
| R12 duplicate warning | `review-reads.ts` `adjustmentMatches`, `duplicateCandidates` | **stays** |

## 4. The map, unmap and connection routes

| # | Where | Now | Mark |
|---|---|---|---|
| 4.1 | `apps/web/src/routes/api/v1/entities/[id]/provider-accounts/[pa]/+server.ts:14–31` (PATCH), `mapBody` in `schemas.ts` | `{custodialAccountId, tracked?}`, manager, no step-up, rate limit `map`, one 404 | **changes**: a map to a custodial account takes `feedStart` (required when the custodial account has no open covered range; P1 decides when). An unmap may take `feedEnd` (P3). New refusals, §8.4 |
| 4.2 | `packages/import/src/link.ts:141–157` `mapAccount` | one UPDATE | **changes**: writes the range under the entity's counter lock, in the same transaction as the UPDATE |
| 4.3 | `0038:62` `GRANT UPDATE (custodial_account_id, tracked) ON provider_account TO poly_app`; policy `provider_account_update` `0038:66` | a bare column write | **changes**: either the grant goes and a definer does the map (`app.map_provider_account`, like `app.unlink_connection`), or a guard trigger on the UPDATE refuses a map that has no matching range row written in the same transaction. My lean is the definer, since the dates and the mapping are then one call (open point D1) |
| 4.4 | `0038:299–322` `audit_provider_account_mapped`, trigger `provider_account_50_audit` | payload `{provider_account_id, from, to}` | **stays**; the range write gets its own audit kind (§8.5) |
| 4.5 | `0046:190` `app.unlink_connection`, `0046:232` `finish_unlink` | state only; the mapping stays, and ingest stops when the state leaves `linked` | **changes** if an unlink ends the feed (P3). The mapping is left in place today, so an unlinked connection's account still reads as "fed" with no end |
| 4.6 | `apps/web/src/lib/connections/api.ts:40`; `routes/custodial-accounts/connections/+page.svelte` | the map control, `tracked` follows the mapping | **changes**: the start date field, the refusal states (ux-220 is drawing them) |
| 4.7 | `POST …/connections` (`link.ts` `linkConnection`, step-up, POLY-205) | creates provider accounts unmapped | **stays** |
| 4.8 | `packages/import/src/ingest.ts:49` | ingests `tracked` accounts only | **stays**. Rows dated before the start are still written. Q6 keeps them and never offers them |

## 5. For review and posting

| # | Where | Mark |
|---|---|---|
| 5.1 | `packages/posting/src/list.ts:122` For review read (`status = 'unposted'`) | **changes**: a row dated outside every covered range of its custodial is not offered. Either it is filtered out, or it is listed with a marker and no Review (open point U1, ux-220) |
| 5.2 | `packages/posting/src/write.ts:110–175` (single), `:247–266` (bulk); `checks.ts` `CHECK_CODES`; `refusals.ts` | **changes**: a new gate refusal, e.g. G3 `outside_feed`, with a ledger map row like `before_opening` (`errors.ts`). `ERROR_CODES` 49 → 50 |
| 5.3 | `0052:156` `check_import_entry` | **changes** (or a new deferred definer beside `_47`): refuse an `import` entry that consumes a raw row dated outside every covered range of its custodial account. This is the database half of Q6 and of the Principal's "a bank transaction dated inside the hand-kept range is refused at posting" |
| 5.4 | `list.ts:209` Posted read | **stays** |

## 6. Pages and texts

| # | Where | Mark |
|---|---|---|
| 6.1 | `apps/web/src/lib/custodial/CardMenu.svelte:14`, `apps/web/src/lib/accounts/ActionsMenu.svelte:49` (`noFeed` disables actions) | **changes**: an unfed account offers New entry / Set opening balance |
| 6.2 | `apps/web/src/lib/custodial/linked.ts:13–38`, `apps/web/src/lib/journal/types.ts:26,52`, `posting/src/checks.ts:150` (`feedStart: string \| null`) | **changes**: the DTO carries the covered ranges (or start and end), not one computed date |
| 6.3 | `apps/web/src/lib/journal/OpeningDialog.svelte:45–207`, `AdjustDialog.svelte:78–294`, `adjust.ts:46–56,115`, `refusals.ts:20–78`, `requests.ts:20–50`, `server/journal.ts:35–38` | **changes**: floors and caps from the stored dates; `no_imports` goes or narrows; the New entry dialog gains the inside-feed refusal |
| 6.4 | `apps/web/src/lib/accounts/copy-manage.ts:12–19` (`HELD_COPY`) | **changes** if a "Yes" answer must say the account is kept by hand until a feed is mapped (criterion 8; ux-220) |
| 6.5 | `apps/web/src/lib/api/registry.ts:159–172` | **changes**: the 409/422 descriptions; the map PATCH's new body and refusals; `openapi.json` regenerated |

## 7. Test pins that hold today's behaviour (each **changes** unless marked)

| File | What it pins |
|---|---|
| `tests/db/adjustment-feed.test.ts:59,107,138,155` | no raw row → refused / `no_imports`; unmapped → F2 text. These become the stored-date cases |
| `tests/db/linked-opening.test.ts:32,54,64,110,161` | feed start = earliest row of any status; a `manual` line on the locked account is refused with M1 |
| `tests/db/manual-entry-guards.test.ts:123,169` (SC1, SC2: a custodial pair refused with M1) and `:328` (catalog pins) | the custodial refusal of `manual` |
| `tests/db/helpers/manual.ts:92` | the `prosrc` texts of 0053/0054 |
| `tests/db/manual-entry-reads.test.ts:52` | `takes` order (custodial first) |
| `tests/db/import-link.test.ts:157,166`, `import-link-post.test.ts`, `import-persona-link.test.ts`, `locked-routes.test.ts`, `posting-bulk.test.ts`, `tests/db/helpers/web-api.ts` | the map PATCH's body and answers |
| `tests/db/import-opening.test.ts` | R10: **stays** |
| `tests/db/chart-routes.test.ts`, `closed-accounts-markers.test.ts`, `manual-entry-routes.test.ts`, `tests/db/helpers/adjust.ts` | `feedStart`, `canOpen`, `canAdjust`, `no_imports` |
| `apps/web/src/lib/{accounts/view,custodial/linked,journal/adjust,journal/posted,transactions/rows.ssr}.test.ts` | the DTO's `feedStart` |
| `apps/web/tests/e2e/linked-entries.spec.ts`, `linked-fixtures.ts`, `connections.spec.ts` | the floors; the map control |
| Standing guards: `packages/db/sql/definers.json` (132), `infra/postgres/gate-check.sql`, `infra/backup/restore-lib.sh` + `tests/db/drill-trigger-list.test.ts` (`LEDGER_TRIGGERS`), `tests/db/pgtap/02_rls_catalog.sql`, `11_poly_app_grants.sql` (4.3's grant), `packages/tenancy/permission-matrix.json` (map row), `registry.test.ts`, `ERROR_CODES` (49), `tests/layers/journal-sql.test.ts` | counts move with §8 |

## 8. New (not in the sketch, or changed from it)

### 8.1 The stored dates: one column is not enough
Sketch §6.2 stored one set-once `feed_start` on `custodial_account`. Criterion 4 (a feed ends, then a later feed starts after the latest hand entry) gives an account **several covered ranges**, with hand-kept gaps between them. With one column, a second feed's later start would reopen the first feed's dates to hand entries. That breaks the invariant. So the shape is one of:
- **(a) a range table** `custodial_feed_range (entity_id, custodial_account_id, starts_on date, ends_on date NULL)`, with an exclusion constraint so no two ranges of one account overlap (`daterange` + `btree_gist`. No migration installs `btree_gist` at this sha (git grep), so the ruling picks either the extension, which seceng and devops review on the image, or a guard trigger that checks overlap under the counter lock), at most one open range per account, and append-only except for the moves of §8.3. **My lean.**
- **(b) two columns** `feed_start`, `feed_end` with a set-once guard, and a second feed refused for good (criterion 4 cut). Smaller, but it does not meet criterion 4.

Every reader in §1 then reads "the covered ranges of this custodial". There is one SQL helper (an SQL-language definer or a shared expression), pinned once, as F1 and F2 do now.

### 8.2 The rule, against the ranges (D = the entry's date)
- `manual` line or `opening` on a locked account: D lies in no covered range. An opening also stays before the first range and before every live non-opening line (F1's `v_first`).
- `adjustment`: D lies in a covered range (A1: an ended one too?).
- `import`: the raw row's date lies in a covered range of the custodial account the row's provider account is mapped to (§5.3). A row outside is kept and never offered.
- A new range (a map): its start must be after every live `manual` or `opening` line on the account, and after the end of the last range. Hand posts and range writes serialise on the entity's counter lock (the O2 / `_47` pattern; the race is tested).

### 8.3 Moving a feed start on purpose (the Principal's criterion of 2026-12-13)
- **Earlier**, to S′ < S: refused if a live `manual` or `opening` line, or an earlier range, lies in [S′, S). Rows in [S′, S) become postable.
- **Later**, to S′ > S: refused if a live `import` entry (or an adjustment, A1) is dated in [S, S′); the manager reverses those first. Otherwise it is the "itemise pre-feed history by hand" path, with the opening corrected by the existing Correct entry.
- Who may move it and which way, step-up, and the audit record are the Principal's (P4, P5). Its mechanism is one definer, `app.move_feed_start(entity, range, new_date)`, plus an audit event with the old and new dates.

### 8.4 New refusals (texts to be ruled)
At the map: start not after the latest hand line; start inside or before an earlier range; a second open range. At the move: as §8.3. At posting: outside every range (5.2). At a `manual` line: inside a range. Expect 4–6 new route codes (`ERROR_CODES` 49 → about 54) and one or two new `LedgerInputError` codes.

### 8.5 Audit
New kinds such as `custodial_feed.started`, `.ended`, `.moved`, with the old and new dates. `provider_account.mapped` stays as it is.

### 8.6 Existing data (migration backfill)
Every custodial account with raw rows today gets one range starting at today's computed start (§1's read; R-47 means it may have moved since an earlier adjustment). Its end is NULL while a provider account is mapped; otherwise (P3) the latest row's date. Postconditions: every live adjustment lies in a range; no live `opening` lies in or after one. The lead runs a read-only staging check before merge, as with POLY-216's CHECK.

### 8.7 Correcting a wrongly picked start (criterion 7)
This is §8.3's move, with the same definer, audit and refusals. A start picked later than the true start leaves earlier rows unposted, and they become postable after the move. A start picked earlier and already posted from needs its imports reversed first.

## 9. Size (unmeasured)

Revised up from sketch §6.4 ("Standard-to-Full, smaller than POLY-216"):
- **Migration:** one migration with 1 table or 2 columns, 1 exclusion constraint, the backfill and its postcondition. Replaces `check_manual_line`, `check_manual_entry`, `check_import_entry` (or adds a definer beside `_47`). Adds 2–3 definers (map, move, a range helper) plus a guard on the `provider_account` UPDATE or the revoke of 4.3.
- **TypeScript:** six reads (§1), `manual.ts` steps, `entryAccounts`, two posting gates, the map route and a move route.
- **Pages:** the map dialog, the move control, the unfed card and chart menus, the floors in three dialogs, For review's out-of-feed rows.
- **Tests:** about 15 existing files re-pinned (§7), plus about 40 new cases (ranges, the exclusion, set and move, the map race, the posting refusal, the backfill, the parity pin).

The estimate is **about the size of POLY-216 (0.9–1.2×)**. Range (b) brings it to about 0.7×, but cuts criterion 4. Most of the risk sits in replacing the three guard functions POLY-216 just had reviewed, and in the map route gaining dates and possibly step-up.
