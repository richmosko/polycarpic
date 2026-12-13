# POLY-216 ruling: hand entries on linked accounts (architect)

Re-issued whole. It folds seceng's conditions (`seceng-conditions.md` @ `7e44ebd2`: SC1–SC13, §4 exemptions, §9, §12, and §15's F2 conditions 1–4, which bind the build), every Principal pick recorded on POLY-216.md up to `c99d9132`, and rule F2 (`architect-points.md` §5 @ `b3aca92e`). Read against the design at `067ff868` (`docs/DESIGN/styled-screens/linked-entries.html`, 45 states; spec § Entries on linked accounts and § Transactions workflow → Possible-duplicate warning; flow 5.23). Error codes and texts here are exact; tests take them from here. POLY-211's ruling (`reviews/POLY-211/ruling.md` with its addenda) stands wherever this file is silent. No point is open.

## 0. In one paragraph

A **reconciliation adjustment** is a hand entry with a third marker, `source_ref = 'adjustment'`. It has exactly two lines: one on a custodial account's **locked account** (the cash sub-account of a checking, savings or brokerage account, or a card's one liability account, the definition `check_import_entry` uses), and one on the entity's new **3200 Reconciliation adjustments** equity account or any account that takes entries by hand. It is dated on or after that account's **feed start**. The reason is the entry's description, so it is chained. An **opening balance** may name a locked account, dated strictly before its feed start and before any live line on it. **Unmarked entries are refused** by a never-NULL `CHECK` on `journal_entry`, and `poly_app` loses the grants that let a manager session write bank rows; together these close R-46. Resolve transfer and Match to that entry are POLY-71's. Bond amortisation, return of capital and position discrepancies are lot adjustments under POLY-67.

## 1. The rules

| # | Rule |
|---|---|
| R1 Marker | `'adjustment'`. A hand marker everywhere 0053 says "`manual` or `opening`": never on a reversal (L0), kept by its replacement (S1), replaced only once reversed (R1), dated no later than today UTC + 1 (D1), in its account's currency with base = native and no rate (C1/L2). Set only in `@poly/ledger`, never from a request. |
| R2 Account | **`3200 Reconciliation adjustments`**: class equity, `normal_side` credit, parent `3000`, `system_key = 'reconciliation_adjustments'`, **one per entity**. It is in the `base` template and seeded into every live entity by 0054 (§3). Closed to `manual` lines (L3: it has a system key), to imports (P1, `journal_line_postable`'s key list), to `opening` (L4/O1) and to children (R5). |
| R3 Shape | Exactly two lines. Line A is on a **locked account** of a custodial account of the entity: `checking`, `savings`, `brokerage` → its `nature_class = 'cash'` sub-account; `credit_card` → its liability account when it has exactly one. Line B is on 3200 or on an account on the hand predicate. Opposite sides, equal amounts. A locked account that is inactive is refused (the line trigger). Crypto and tax-authority custodials have no locked account, so they take none. |
| R4 Direction | `decrease` puts line A on the side opposite the account's stored `normal_side`; `increase` puts it on that side. Line B takes the other side. (Card: "Decrease what you owe" debits the liability.) |
| R5 Reason | Required: the entry's `description`, 1 to 500 code points of its NFC form, no control or bidirectional character, refused and never cut (POLY-211 A9, SC9). Chained and exported. The Posted name "Balance adjustment · {custodial name}" is composed on read and never stored. |
| R6 Brokerage | Cash sub-account only. Holdings and their discrepancies are lot adjustments (POLY-67). |
| R7 Feed start | For a locked account: `min(raw_transaction.posted_date)` over the provider accounts whose `custodial_account_id` is the locked account's custodial, **any status**. No such row means no feed start. A stored start date picked at linking replaces this computed one in POLY-220. |
| R8 Opening on a linked account | POLY-211's opening rules hold (two lines, one on 3100, one live opening per account, the sign by `normal_side`), and the non-3100 line may be on a locked account. **F1:** the opening is refused when there is no feed start (`no_imports`; the page does not offer it), when it is dated on or after feed start, or when it is dated on or after the earliest `posting_date` of a live line already on the account (a line of an entry that is not a reversal, has no reversal and is not an `opening`). The last clause holds whatever the provider links say, so unlinking and relinking move nothing. |
| R9 Adjustment date | **F2:** an adjustment is refused when its locked account has no feed start (`no_imports`), or when it is dated before feed start (`before_feed`). No opening clause is needed: F1 makes every live opening earlier than feed start. An unlink leaves no raw row (refused), and a relink to a later feed raises the floor. |
| R10 Later import before the opening | Refused at posting: an `import` entry consuming a raw row dated **on or before** the posting date of a live opening on that row's custodial's locked account. The row stays For review (`#for-review-before-opening`). The way out is Correct entry on the opening with an earlier date. At the routes it is the G3 refusal `before_opening`: single post 409 `{code: 'before_opening'}`; Post selected reports that row `needs_review` with `gate: 'G3', code: 'before_opening'` and goes on with the rest (§5, `architect-points.md` §8). |
| R11 Pre-feed history | One opening balance, then imports. Itemised history from before the feed comes by file import (POLY-77), not by hand. A custodial account with no feed takes no hand entry in this loop; POLY-220 owns that. |
| R12 Duplicate warning | Advisory, never a control. Rule: same custodial account, same amount and direction, `posted_date` within **one day either side** of the adjustment's date (a constant; no setting exists), raw rows For review (unposted) or Posted. It is read under RLS as the caller (manager), never through a definer, and discloses only rows the caller already reads on Posted. The page calls it at most once per field commit (a blur or a change of date, direction or amount) or Post press, never per keystroke. It drives the dialog warning (`#adjust-dup*`, with **Match to that transaction instead**, client-only) and the For review mirror line. No badge or Dismiss is stored. |
| R13 Not in this loop | Resolve transfer and **Match to that entry** (an import linked to an existing adjustment) go to POLY-71. The mirror line's action is **Open that entry** (popover → Correct entry). Cash in Transit takes no line from any marked or unmarked entry. |
| R14 OBE and gains | 3100 takes only an `opening` line; 4100/4200 take nothing by hand. With the CHECK (§2) no unmarked entry reaches either. Realized-gain adjustments, return of capital and bond premium or discount amortisation are lot adjustments (POLY-67). The bond sits on a securities account (G7), and amortisation changes the lot's adjusted basis, which ARCH §3.2 holds equal to that account. Correcting a posted import is POLY-219. |
| R15 Who | Manager or owner; viewer 403; any other caller one identical 404 (C-96). No step-up on an adjustment, an opening or their correction. |
| R16 Correct entry | On an adjustment: reversal + replacement, both or neither. The replacement keeps `'adjustment'`, the same custodial account and F2, with a new reason. A posted adjustment is never re-checked, so one left without a feed by an unlink stays valid, but its correction is refused until the account is linked again (POLY-220 owns accounts with no feed). |

## 2. The database refusal of unmarked entries, and the import path

- **The constraint, exactly:** `ALTER TABLE public.journal_entry ADD CONSTRAINT journal_entry_marked CHECK (CASE WHEN reverses_entry_id IS NULL THEN source_ref IS NOT NULL AND source_ref IN ('import', 'manual', 'opening', 'adjustment') ELSE source_ref IS NULL END) NOT VALID;`
  - **Never NULL:** each branch is a non-NULL boolean. A plain `source_ref IN (…)` is NULL on a NULL marker, and a CHECK passes on NULL.
  - A reversal carries no marker of any kind; every other entry carries one of four.
  - It fires under replica mode, and `DISABLE TRIGGER` cannot switch it off. `pg_dump` places a NOT VALID check after the data, so `restore-lib.sh`'s `pg_restore` loads a ledger holding older unmarked rows; a `--disable-triggers` restore keeps the constraint.
  - Pinned from `pg_get_constraintdef` whole, with `convalidated = false`.
- **Existing rows:** none is read or rewritten (append-only; `source_ref` is chain field 11). Older unmarked rows stay readable, chained and exportable. They can be reversed, since a reversal needs no marker. They cannot be replaced: an unmarked replacement is refused by the CHECK, a hand-marked one by S1, and an `import` one by `check_import_entry` (no draft). No route offers either. The lead's read-only staging check before merge: `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id IS NULL AND (source_ref IS NULL OR source_ref NOT IN ('import','manual','opening','adjustment'));` → expected 0.
- **The import path:** revoke from `poly_app` the INSERT on `import_batch` (`0038:70`), `raw_transaction` (`0038:77–78`), `raw_transaction_payload` (`0038:84`) and `raw_transaction (provider_category)` (`0050:140`, `poly_app` only), and drop the `poly_app` insert policies `import_batch_insert`, `raw_transaction_insert` and `raw_transaction_payload_insert`. The `provider_connection` and `provider_account` grants stay (the link and map routes). `poly_worker`'s grants are unchanged. An `import` entry is then bound to bank rows only the worker wrote. **R-46 closes.** File import (POLY-77) reopens the bank-row path by design and carries its own provenance criterion.
- **Type:** `EntryInput.sourceRef` is required, typed `'import' | 'manual' | 'opening' | 'adjustment'`. `correctEntry`'s replacement requires it. `writeReversal` writes NULL.

## 3. Migration 0054 (`0054_linked_hand_entries.sql`, custom, one file)

Order: grants and the CHECK as `poly_owner`; function replacements and the new definer as `poly_journal`; the seed and its postcondition as `poly_owner` in a `NO FORCE ROW LEVEL SECURITY` block (the owner reads nothing under FORCE, 0052's pattern), with FORCE back on in the next statement. Every 23514 below is exact.

1. `journal_entry_marked` (§2).
2. The revokes and policy drops (§2).
3. **Seed 3200**: one `chart_template_account` row in `base`; one `ledger_account` per live entity (`purged_at IS NULL`), whose parent is the entity's `system_key = 'equity'` account. **Refuses** `ledger account number 3200 is taken on % entities` if any live entity already holds number 3200. Postcondition: every live entity holds exactly one `reconciliation_adjustments` account (number 3200, class equity, `normal_side` credit, parent its `equity` account); refuses otherwise.
4. **`CREATE OR REPLACE app.ledger_account_shape()`** from 0052's body: R5's key list gains `'reconciliation_adjustments'`. Nothing else changes.
5. **`CREATE OR REPLACE app.journal_line_postable()`** from 0052's body: the `v_bad` key list gains `'reconciliation_adjustments'`. Nothing else changes.
6. **`CREATE OR REPLACE app.check_manual_line()`** from 0053's body:
   - L0 and L2: the hand set gains `'adjustment'`.
   - L4 (`opening`): the non-3100 line may also be on a locked account of the entity.
   - **L5 (new, `adjustment`)**, `journal entry % is not a reconciliation adjustment`. Refuses when:
     - the entry already has two lines;
     - or this line is on none of: a locked account, the entity's `reconciliation_adjustments` account, the hand predicate;
     - or the existing line and this one are both on locked accounts;
     - or neither of them is.
   - L1 and L3 are unchanged.
7. **`CREATE OR REPLACE app.check_manual_entry()`** from 0053's body:
   - S1, R1, L0's entry rule, D1 and C1: the hand set gains `'adjustment'`.
   - O1: the non-3100 line may also be on a locked account.
   - **F1 (`opening` on a locked account)**, `ledger account % opening balance is not before its feed`: no feed start, or `posting_date >=` feed start, or `posting_date >=` the earliest live non-opening line on the account (R8).
   - **A1 (`adjustment`)**, `journal entry % is not a reconciliation adjustment`: not exactly two lines with one on a locked account and one on `reconciliation_adjustments` or the hand predicate, with opposite signs.
   - **F2 (`adjustment`, after A1)**, `journal entry % is dated before its account's feed`: line A's custodial has no feed start, or `posting_date <` feed start (R9). F1 and F2 read feed start with one SQL (a shared expression or helper), pinned in the `prosrc` pin; a NULL minimum is a refusal, never "no bound".
   - M1 and O2 are unchanged.
   - It reads `raw_transaction (provider_account_id, posted_date)`, `provider_account (custodial_account_id)` and `custodial_account (id, entity_id, account_type)`, all already granted to `poly_journal` (`0040:38, 42`). **No new grant.** Reads go through `poly_journal`'s `USING (true)` policies, never RLS.
8. **`app.check_import_opening()`** (new definer, owner `poly_journal`, `SET search_path = ''`, no EXECUTE for any login role) on `CREATE CONSTRAINT TRIGGER journal_entry_47_import_opening AFTER INSERT ON public.journal_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`, ENABLE ALWAYS.
   - It returns at once unless `source_ref = 'import'`.
   - It refuses `raw transaction % is dated on or before its account's opening balance` (R10).
   - It serialises with the opening on the entity's counter lock, as O2 does (unmeasured; tested in §8).
9. **`CREATE OR REPLACE app.refuse_custodial_reparent()`** from 0050's body (`0050:154–168`), defence in depth.
   - It keeps the custodian check and the tax-tag check, in that order, then adds: when `parent_id` changes and `OLD.system_key IS NOT NULL OR OLD.parent_id IS NULL`, `ledger account % is a system account; its parent cannot change`.
   - It stays invoker; `ledger_account_40_parent_lock` is unchanged.
   - Why it is depth, not a control: no login role can move an account (`poly_app` UPDATE `(parent_id)` revoked at `0050:138`). The lock keeps a seeded tree a tree against the owner and a superuser: a root moved under its own descendant would leave the recursive `up` walks with no root, and the move writes no audit row.
10. `CREATE` on `app` is revoked from `poly_journal` at the end, as in 0053.

**Replaced functions: 5**, each diffed in the build review against its latest prior body (0052 ×2, 0053 ×2, 0050 ×1). A diff may only add the listed set members, widen L4/O1 by the locked-account branch, add L5, F1, A1, F2, or add the parent-lock clause; any other changed line fails the review. **Moved with it:**
- `definers.json` 131 → 132;
- `gate-check.sql` definers gain `('app.check_import_opening()', 'poly_journal')`;
- `LEDGER_TRIGGERS` gains `public.journal_entry:journal_entry_47_import_opening` (`drill-trigger-list.test.ts`);
- the catalog pins (prosecdef, owner, `search_path`, `tgenabled = 'A'`, no EXECUTE);
- the `prosrc` pin over all 6 functions, carrying every POLY-211 text and every text above;
- `pgtap/11_poly_app_grants.sql` lists the surviving `poly_app` grants on the five import tables exactly;
- `02_rls_catalog.sql` drops the three policies;
- the migration journal and snapshot;
- the closing step: every `tests/db` file once locally.

## 4. `@poly/ledger` and `@poly/posting`

- **Writes** (`packages/ledger/src/manual.ts`; POLY-211 §2.1's step order, savepoint and `policyRefusal` unchanged):
  - `postAdjustment(tx, entityId, {custodialAccountId, direction: 'increase' | 'decrease', amount, postingDate, reason, offsetAccountId: string | null}) → {entryId, journalNumber}`. Step 5, under the counter lock:
    1. resolve the locked account (none → `not_adjustable`);
    2. read feed start (none → `no_imports`; `postingDate <` feed start → `before_feed` with `feedStart`);
    3. check the offset: `null` → the `reconciliation_adjustments` account, found by `system_key`; otherwise the hand predicate, else `not_postable` + `line: 2`;
    4. write line 1 (locked), then line 2.
  - `postOpeningBalance` widens to a locked account; step 5 refuses `no_imports`, and `before_feed` with `feedStart` when F1's date clauses fail.
  - `correctManualEntry` takes `{kind: 'adjustment', direction, amount, postingDate, reason, offsetAccountId}`. The custodial account is the original's. Step 5 runs F2 as `postAdjustment` does.
  - `LedgerInputError` gains `not_adjustable`, `no_imports`, and `before_feed` with `feedStart: string`.
- **Reads** (`manual-reads.ts`, `custodial.ts`, `chart.ts`; the journal-SQL lint keeps them in this package):
  - `ManualEntry.source` gains `'adjustment'`; an adjustment also carries `custodial: {id, name}` and `signedAmount` (line 1's `native_amount`).
  - `EntryAccount` gains `systemKey: string | null` (the per-key picker texts).
  - `ChartRow` gains `canAdjust` (manager, locked, active, `feedStart` set) and `feedStart: string | null`. `canOpen` widens to locked accounts with `feedStart` set.
  - The Custodial Accounts card, per account: `canAdjust`, `lockedAccountId`, `opening: {entryId, journalNumber} | null`, `feedStart`, `adjustments: {count, net, last: {date, reason} | null}` (live adjustments dated this calendar year UTC), and `staged: {count, first: {date, payee, amount} | null}` (raw rows on its provider accounts with no posted draft).
  - `duplicateCandidates(tx, entityId, custodialAccountId, {date, direction, amount}) → {rawTransactionId, date, payee, amount, status: 'review' | 'posted', entryId | null, journalNumber | null}[]`: nearest date first, For review first on a tie, at most 3. `amount` is `raw_transaction.amount` as text with the bank's sign, for both statuses (`"-9.00"`); the page adds + or −.
- **`@poly/posting` (`list.ts`):** `ManualRow.source` gains `'adjustment'` with `custodial` and `signedAmount`. The For review row gains `adjustmentMatch: {entryId, journalNumber, date, amount} | null` (R12, computed on read) and `beforeOpening: {journalNumber, date} | null` (R10).

## 5. Routes (one new GET; `ERROR_CODES` 45 → 49; no new `LimitedAction`)

| Route | Change |
|---|---|
| `POST …/journal-entries` | the body gains `{kind: 'adjustment', custodialAccountId, direction, amount, postingDate, reason, offsetAccountId: uuid \| null}` (strict); `{kind: 'opening', accountId, …}` accepts a locked account |
| `POST …/journal-entries/{entryId}/correct` | gains `{kind: 'adjustment', direction, amount, postingDate, reason, offsetAccountId}` |
| `GET …/custodial-accounts/{ca}/duplicates?date&direction&amount` (new) | manager 200; viewer 403; a non-member, unknown or malformed entity or `ca`, or a locked seat: the one 404; rate limit `entry` (shared); runs as `poly_app` under RLS; the query string appears in no log line |

Order, body cap (128 KiB), rate limit `entry`, the 42501 re-read on the SQLSTATE, the synchronous disable and no-answer text, and a refusal using no number: all as POLY-211. Log `entry_kind` enum gains `'adjustment'` (`packages/config/log.schema.json`); `line_count` is 2; the keys are exactly `entity_id`, `entry_kind`, `line_count`.

| Status, code | Body | Page text |
|---|---|---|
| 422 `not_adjustable` | `{code}` | the unexpected-error text (the page offers Adjust balance only on a locked account) |
| 422 `no_imports` | `{code}` | the unexpected-error text (the page offers neither action before the first import) |
| 409 `before_opening` (`POST …/drafts/post`) | `{code}` | the `#for-review-before-opening` explanation, after the list re-reads (R10's backstop; `architect-points.md` §8) |
| 409 `before_feed` | `{code, feedStart}` | the design's `before_feed` row: for Set opening balance as drawn; for Adjust balance, ux's text naming `feedStart` as the earliest date |
| others | as POLY-211 | POLY-211 §4 and its Addendum 1, with "the adjustment" in the no-answer sentence |

## 6. Every drawn state → route and data (45 states at `067ff868`)

| States | Source |
|---|---|
| `#ca-menu`, `#ca-menu-opening-taken`, `#ca-menu-no-imports`, `#ca-menu-brokerage`, `#ca-viewer`, `#ca-empty` | card read: `canAdjust`, `opening`, `feedStart` |
| `#chart-menu` | `chartTree`: `canAdjust`, `canOpen`, `opening`, `feedStart` |
| `#adjust`, `#adjust-filled`, `#adjust-offset`, `#adjust-offset-picker`, `#adjust-card`, `#adjust-invalid`, `#adjust-posting`, `#adjust-brokerage` | client; `entryAccounts` for the offset picker; `normalSide` for the sides (R4); `feedStart` for the date floor |
| `#adjust-pending` | card read `staged` |
| `#adjust-dup`, `#adjust-dup-posted` | `GET …/duplicates` |
| `#adjust-posted`, `#posted`, `#adjust-popover`, `#viewer-posted`, `#viewer-popover` | POST 201; `ManualRow` `source: 'adjustment'` |
| `#adjust-correct`, `#adjust-correct-changed`, `#adjust-corrected` | `ManualRow`; POST `…/correct` `{kind: 'adjustment'}` |
| `#adjust-refused-role`, `#adjust-refused-network`, `#adjust-refused-unavailable` | POLY-211 §4 rows |
| `#opening`, `#opening-date-error`, `#opening-card`, `#opening-posting`, `#opening-posted`, `#opening-on-posted`, `#opening-popover` | card or chart read `feedStart`; POST `{kind: 'opening'}` |
| `#opening-refused-feed` | 409 `before_feed` |
| `#opening-refused-exists` | 409 `opening_exists` |
| `#for-review-mirror` | review row `adjustmentMatch` |
| `#for-review-before-opening` | review row `beforeOpening` |
| `#picker-obe`, `#picker-transit`, `#picker-gains`, `#picker-adjustments`, `#picker-linked` | `entryAccounts` `takes` + `systemKey` |

**Edits (ux-216, before frontend builds the dialog):**
- F1. Adjust balance's Date field takes a floor of `feedStart`, with help naming it.
- F2. The `before_feed` refusal row for Adjust balance.
- F3. **Adjust balance** is listed `aria-disabled` before the first import, with the reason `#ca-menu-no-imports` already draws for Set opening balance; the chart menu likewise.

## 7. Who builds what

| Sub-issue | Owner | Builds | Paths |
|---|---|---|---|
| POLY-216c | ux-216 | §6 edits F1–F3 | `docs/DESIGN/**` |
| POLY-216b | seceng-216 | the 0054 review (5 replacement diffs, 1 new definer, the revokes, the CHECK); SECURITY C-96, the R-46 closure, §4.2.1 (the duplicates GET row; the adjustment on the hand-entry row) | `docs/SECURITY/**`, `process/cairn/reviews/POLY-216/**` |
| qa | qa-216 | §8, red first; the seam (§4 DTOs) first | `tests/**`, `packages/*/src/*.test.ts`, `apps/web/src/**/*.test.ts`, `apps/web/tests/e2e/**` |
| backend | backend-216 | 0054 + meta; `packages/ledger/src/manual.ts`, `manual-reads.ts`, `custodial.ts`, `chart.ts`, `chart-types.ts`, `entry-sql.ts`, `index.ts`, `errors.ts`; `packages/posting/src/list.ts`; the two routes + the new GET; `apps/web/src/lib/api/schemas.ts`, `registry.ts`; `apps/web/openapi/openapi.json`; `packages/config/log.schema.json`; `packages/db/sql/definers.json`; `infra/postgres/gate-check.sql`; `infra/backup/restore-lib.sh`; `packages/tenancy/permission-matrix.json` (row `upload-csv-ofx` becomes manager deny; the duplicates GET row; the adjustment in the hand-entry note) | as listed |
| frontend | frontend-216 | the card menu and details rows; the Adjust balance dialog and its correction; opening on linked accounts; the chart row menu; Posted adjustment rows and popover; For review mirror and before-opening lines; picker texts | `apps/web/src/**` except backend's files |
| POLY-216a | architect | the pins review, the build review, ARCH after green: §3.2 hand entries (marker, CHECK, locked accounts, feed start, F1/F2), §3.2a, §3.6 (3200), §4.2a (adjustment), §4.3 (resolve transfer → POLY-71) | `docs/ARCH/**` |

## 8. Tests (qa; each refusal asserts status, code and the exact text or SQLSTATE and text above)

**The CHECK (SC1, SC7, SC8):**
- 6 cases, each as `poly_app` manager and as superuser under `session_replication_role = replica` (12 in all):
  - refused: a non-reversal with `source_ref` NULL (the first assertion; red against a plain `IN` form), `'Manual'`, `''`, `'other'`, and a reversal carrying `'import'`;
  - passes the CHECK: a reversal with NULL.
- Plus: the `pg_get_constraintdef`/`convalidated` pin; a restore with an unmarked row loads; an unmarked insert after a `--disable-triggers` restore is refused; a type test that omitting `sourceRef` fails to compile.

**Revokes (SC3):** each of the 4 INSERTs as `poly_app` manager → 42501 (the `provider_category` column alone included); the worker's ingest still inserts; the pgTAP grant list is exact.

**Shape (SC4, L5/A1), 12 cases, refused with L5's text at insert:**
- locked + 3100;
- locked + Cash in Transit;
- locked + 4100;
- locked + another entity's account;
- locked + another custodial's locked account;
- 3200 + a hand account (no locked line);
- a third line after two good ones under `SET CONSTRAINTS ALL IMMEDIATE`;
- 3100 as the first line.

**A1 at commit, with `_13` dropped in a rolled-back transaction:**
- one line;
- the same side twice (assert which check answers first);
- locked + 3200 + a third line;
- the locked account of an inactive custodial (refused).

**Closed accounts (SC5):** 4 markers × 5 accounts (3100, 3200, Cash in Transit, 4100, 4200), each refused with its text except `opening` on 3100 and `adjustment` on 3200. Plus: 3200 cannot be made inactive and cannot take a child.

**F1 (SC2, SC12):**
- dated on feed start: refused;
- the day before: commits;
- feed start set by an unposted row only;
- no raw row: `no_imports`;
- an import dated D, its provider account unlinked, then an opening dated D+1: refused; D−1: commits.

**F2 (R9; the 5 cases qa pins):**
1. Dated the day before feed start: refused (23514 F2 text; route 409 `before_feed` with `feedStart`).
2. Dated on feed start: commits.
3. No raw row at all: refused (route 422 `no_imports`); and a locked account whose only provider account is unlinked: refused with the F2 text (fail closed, §15.3).
4. Feed start set only by an unposted raw row: the bound still holds.
5. The adjustment correction with a replacement dated before feed start: refused the same way.
Each is shown red against 0054 without F2.

**R10 and races (SC12):**
- dates equal: refused;
- the day after: posts;
- two connections held open, both orders: the opening commits, then the import is refused at commit; the import commits, then the opening is refused by F1's line clause.
- at the routes (`architect-points.md` §8): single post of a row dated equal to the opening → 409 `before_opening`, nothing written; Post selected with the middle of three rows refused → `[posted, needs_review G3 before_opening, posted]`; `refusalOf` maps only the exact text.

**Direction (R4):**
- a checking `decrease` credits the cash account;
- a card `decrease` debits the liability;
- **the contra fixture**: as superuser in one explicit transaction, `ledger_account_30_shape` disabled, a checking custodial's cash sub-account stored with `normal_side` credit; `decrease` debits it. ROLLBACK in `finally`; an `afterAll` `tgenabled` pin; the guard named in a comment. It is red if the writer reads class.

**Parent lock (§3.9):**
- as `poly_app`, moving 3200 → 42501 at the grant;
- as superuser, refused with the exact text: move 3200, 3100 and the root 3000, and move 3200 under replica mode;
- as superuser, passes: move a hand-added account, and `SET parent_id = parent_id` on 3200.

**Reason (R5, SC9):**
- `postAdjustment` called directly with `''`, whitespace only, 501 code points, and a control character → each `bad_text`, nothing sent;
- the database holds only `char_length <= 500`, and no test may claim it refuses an empty reason;
- a viewer's page data holds the reason only as the description.

**Duplicates (R12, SC10):**
- finds the twin;
- none for: the opposite direction, ±2 days, another custodial;
- the amount is signed, for one outflow and one inflow candidate;
- viewer → 403; a foreign or malformed `ca` → the one 404;
- the amount appears in no log line;
- typing sends no request, and one Post sends at most one.

**Seed (§3.3, SC13):**
- a live entity planted holding 3200 before 0054 → the migration refuses with the exact text;
- `chart-seed` counts 18 and checks the new row's class, side and parent;
- FORCE is back on `ledger_account`;
- a new entity created after 0054 holds 3200;
- the writer finds 3200 by `system_key`: a user account numbered 3200 planted in another entity does not mislead it.

**Routes (SC11):** POLY-211's route cases, parametrised over `kind: 'adjustment'` and an opening on a locked account. Bodies: `before_feed` adds only `feedStart`; `not_adjustable` and `no_imports` are `{code}`.

**e2e:**
- Adjust balance from the card: decrease, then Posted shows the row signed, with the reason, and the popover offers Correct entry;
- an opening on a linked account, its date floor, and `before_feed`;
- a viewer sees no control.
The whole e2e suite runs once locally (new pages).

**Fixtures (§2's CHECK):** the 41 files that write unmarked entries (inventory §a.2) take a marker.
- `tests/db/helpers/ledger.ts` `seedAccounts` moves its two accounts under `1100` and a tagged income category, and posts `'manual'`.
- A test that needs a line no marker admits uses seceng's §4 exemption 1: a cloned database, a superuser transaction with the named guards off inside it, ROLLBACK in `finally`, the serial group, and an `afterAll` pin. The build review lists each such file.
- The e2e fixtures `custodial-fixtures.ts:49` and `export-fixtures.ts:33` become `postOpeningBalance` calls, each after one raw row inserted as superuser dated after the opening.

## 9. Standing guards this trips

- `tests/layers/journal-sql.test.ts`: every new read is in `packages/ledger/src`.
- `tests/layers/poly-211-unmarked-writers.test.ts`: unchanged and green.
- `packages/db/sql/definers.json`, `infra/postgres/gate-check.sql`, `infra/backup/restore-lib.sh` with `tests/db/drill-trigger-list.test.ts`.
- `tests/db/pgtap/02_rls_catalog.sql`, `tests/db/pgtap/11_poly_app_grants.sql`.
- `packages/tenancy/permission-matrix.json` and the matrix test.
- `apps/web/src/lib/api/registry.test.ts` (39, openapi), `ERROR_CODES` (48), `packages/config/src/log.test.ts` (`entry_kind`).
- `tests/db/chart-seed.test.ts` (18); `chart.ts` `CLOSED_KEYS` and the test files that spell the closed-key list (`chart-routes`, `account-guard-app`, `chart-postable`, `posting-gates-db`, `posting-save`, `account-tree`, `account-routes`).
- `tests/db/per-entity-lock.test.ts:65` (its `import` write group needs another write).
