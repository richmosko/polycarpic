# POLY-216 ruling: hand entries on linked accounts (architect)

Against the tree at `daf6206c`: the design (`docs/DESIGN/styled-screens/linked-entries.html`, spec § Entries on linked accounts and § Transactions workflow → Possible-duplicate warning, flow 5.23), the inventory (`inventory.md` @ `ab30bd0e`), my points (`architect-points.md` @ `6ff228d2`), seceng's preconditions (`seceng-preconditions.md` @ `d0218ef5`) and the lead's picks (POLY-216.md @ `2d4ad852`). Error codes and texts here are exact; tests take them from here. POLY-211's ruling (`reviews/POLY-211/ruling.md` with its three addenda) stands wherever this file is silent.

**Principal's points still open** (each marked `[P:…]` where it bites): D1, D2, D7, D8, D11, D12, A2. This ruling is written on my recommendation for each (`architect-points.md` §1, A2). A different pick changes only the rows marked with it; §9 lists what each alternative changes.

## 0. In one paragraph

A **reconciliation adjustment** is a hand entry with a third marker, `source_ref = 'adjustment'`: exactly two lines, one on a custodial account's **locked account** (the cash sub-account of a checking, savings or brokerage account, or a card's one liability account, the same definition `check_import_entry` uses) and one on the entity's new **Reconciliation adjustments** system account or `[P:D2]` any account that takes entries by hand. The reason is the entry's description, so it is chained. An **opening balance** may now name a locked account, dated strictly before that account's first imported day. **Unmarked entries are refused** by a `CHECK` on `journal_entry`, and `poly_app` loses the grants that let a manager session write bank rows, which together close R-46. **Resolve transfer is split to POLY-71** `[P:D11]`. Bond amortisation and position discrepancies are lot adjustments under POLY-67.

## 1. The points, each answered once

| # | Answer |
|---|---|
| R1 Marker | `'adjustment'`. A hand marker everywhere 0053 says "`manual` or `opening`": never on a reversal (L0), kept by its replacement (S1), replaced only once reversed (R1), dated no later than today UTC + 1 (D1), in its account's currency with base = native and no rate (C1/L2). Set only in `@poly/ledger`, never from a request. |
| R2 Account | `[P:D1]` **`3200 Reconciliation adjustments`**, class equity, `normal_side` credit, parent `3000`, `system_key = 'reconciliation_adjustments'`, **one per entity**, in the `base` template and seeded into every live entity by migration 0054 (§3). Closed to `manual` lines (L3: it has a system key), to imports (P1), and to children (R5). |
| R3 Shape | Exactly two lines. Line A on a **locked account** of a custodial account of the entity (`checking`, `savings`, `brokerage` → its `nature_class = 'cash'` sub-account; `credit_card` → its liability account when it has exactly one). Line B on 3200, or `[P:D2]` an account on the hand predicate. Opposite sides, equal amounts. A locked account of an inactive account is refused (the line trigger). Crypto and tax-authority custodials have no locked account, so they take none. |
| R4 Direction | `decrease` puts line A on the side opposite the account's stored `normal_side`; `increase` on it. Line B takes the other side. (Card: "Decrease what you owe" = debit the liability.) |
| R5 Reason | Required: the entry's `description`, 1 to 500 code points of its NFC form, no control or bidirectional character, refused and never cut (POLY-211 A9, SC9). Chained and exported. The Posted name "Balance adjustment · {custodial name}" is composed on read and never stored. |
| R6 Brokerage | Cash sub-account only (D5). Holdings and their discrepancies are lot adjustments (POLY-67). |
| R7 Opening on a linked account | The opening rules of POLY-211 hold (two lines, one on 3100, one live opening per account, the sign by `normal_side`), with the non-3100 line now also allowed on a locked account. **Feed start** = `min(raw_transaction.posted_date)` over the provider accounts whose `custodial_account_id` is the locked account's custodial, **any status**. The opening's date must be strictly before it. `[P:D7]` With no raw row yet, the opening is refused (`no_imports`); the page does not offer it. |
| R8 Later import before the opening | `[P:A2]` **Refused at posting**: an `import` entry consuming a raw row dated **on or before** the posting date of a live opening on that row's custodial's locked account. The row stays For review (`#for-review-before-opening`). Way out: Correct entry on the opening with an earlier date. |
| R9 Pre-feed history | `[P:D8]` One opening balance only. Itemised pre-feed entries on a linked account are not offered. |
| R10 Duplicate warning | Advisory, never a control (D13, seceng P5.1). Rule: same custodial account, same amount and direction, `posted_date` within **±1 day** of the adjustment's date (a constant: no Duplicate detection window setting exists; "Settings" goes from the copy), raw rows For review (unposted) or Posted. Read under RLS as the caller (manager), never a definer. Discloses only rows the caller already reads on Posted. See §8 O1–O2 for the badge, Dismiss and Match. |
| R11 Resolve transfer | `[P:D11]` **Split to POLY-71** as its acceptance criterion. Nothing to resolve exists (inventory §c). Cash in Transit stays closed to every marked line (L3, P1) and, with §2, to every line. Its states are not built in this loop (§6). |
| R12 OBE and gains | Unchanged and now total: 3100 takes only an `opening` line, 4100/4200 nothing by hand. With the CHECK (§2) no unmarked entry reaches them. Realized-gain adjustments are lot adjustments (POLY-67, DECISIONS 2026-12-12). |
| R13 Bond premium/discount | **A lot adjustment under POLY-67**, not a hand entry here. The bond sits on a securities account (1200), which takes no hand line (G7), and amortisation changes the lot's adjusted basis, which §3.2 "Lots tie to the ledger" holds equal to that account. A note goes on POLY-67 at close. |
| R14 Who | Manager or owner; viewer 403; any other caller one identical 404 (C-96). `[P:D12]` No step-up. |
| R15 Correct entry | On an adjustment: reversal + replacement, both or neither; the replacement keeps `'adjustment'`, the same custodial account, a new reason (D9). |

## 2. The database refusal of unmarked entries (criterion 6, seceng P6, P7)

- **Form:** `ALTER TABLE public.journal_entry ADD CONSTRAINT journal_entry_marked CHECK ((reverses_entry_id IS NULL AND source_ref IN ('import', 'manual', 'opening', 'adjustment')) OR (reverses_entry_id IS NOT NULL AND source_ref IS NULL)) NOT VALID;`
  - Exact expression, pinned from `pg_get_constraintdef` with `convalidated = false`.
  - A reversal carries no marker (any marker, not only hand ones); every other entry carries one of four.
  - A CHECK fires under replica mode and cannot be switched off by `DISABLE TRIGGER`. `pg_dump` places a NOT VALID check after the data, so `restore-lib.sh`'s `pg_restore` loads a ledger holding older unmarked rows.
- **Existing rows:** none is read or rewritten (append-only, `source_ref` is chain field 11). Staging holds 0 entries. A non-empty ledger keeps its older unmarked rows as they are: they stay readable, chained and exportable; they can be reversed (a reversal needs no marker) and cannot be replaced (a replacement needs a marker, and S1 forbids a hand marker on a non-hand original). No route offers either. The lead's read-only staging check before merge: `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id IS NULL AND (source_ref IS NULL OR source_ref NOT IN ('import','manual','opening','adjustment'));` → expected 0.
- **The import path (seceng P6.2, A7):** revoke from `poly_app` the INSERT on `import_batch` (`0038:70`), `raw_transaction` (`0038:77–78`), `raw_transaction_payload` (`0038:84`) and `raw_transaction (provider_category)` (`0050:140`, `poly_app` only), and drop the three `poly_app` insert policies. `provider_connection` and `provider_account` grants stay (link and map routes). An `import` entry is then bound to bank rows only the worker wrote (`check_import_entry`: drafts, dates, locked legs equal to the rows, other lines on P1). **R-46 closes.** File import (POLY-77) reopens it by design; its provenance criterion is on POLY-77 @ `1a8aa7bd`.
- **Type:** `EntryInput.sourceRef` becomes required, `'import' | 'manual' | 'opening' | 'adjustment'`. `correctEntry`'s replacement takes it too. `postEntry`'s only production caller already sets `'import'`.

## 3. Migration 0054 (custom, one file; `0054_linked_hand_entries.sql`)

Order: grants and the CHECK as `poly_owner`; the function replacements as `poly_journal`; the seed and its postcondition as `poly_owner` in a `NO FORCE ROW LEVEL SECURITY` block (the owner reads nothing under FORCE, 0052's pattern), FORCE back on in the next statement.

1. `journal_entry_marked` (§2).
2. The revokes and policy drops (§2).
3. **Seed** `3200 Reconciliation adjustments` `[P:D1]`: one `chart_template_account` row in `base`; one `ledger_account` per live entity (`purged_at IS NULL`), parent = the entity's `system_key = 'equity'` account. **Refuses** (23514, `ledger account number 3200 is taken on % entities`) if any live entity already holds number 3200. Postcondition: every live entity holds exactly one `reconciliation_adjustments` account, number 3200, class equity, `normal_side` credit, parent its `equity` account; refuses otherwise. `chart-seed.test.ts`'s 17 becomes 18.
4. **`CREATE OR REPLACE app.ledger_account_shape()`** (0052:19): R5's key list `('suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain')` gains `'reconciliation_adjustments'`. Nothing else changes.
5. **`CREATE OR REPLACE app.journal_line_postable()`** (0052:289): the `v_bad` key list (l.307) gains `'reconciliation_adjustments'`. Nothing else changes.
6. **`CREATE OR REPLACE app.check_manual_line()`** (0053), from 0053's body:
   - L0 and L2: `IN ('manual', 'opening')` → `IN ('manual', 'opening', 'adjustment')`.
   - L4 (`opening`): "an asset or liability account on the hand predicate" → "… on the hand predicate, **or the locked account of a custodial account of the entity**" (the locked definition as `check_import_entry`'s `locked` CTE, 0052).
   - **L5 (new, `adjustment`)**, 23514 `journal entry % is not a reconciliation adjustment`: the entry already has two lines; or this line is neither on a locked account nor on the entity's `reconciliation_adjustments` account nor `[P:D2]` on the hand predicate; or the entry's existing line is on a locked account and this one is too; or neither is on a locked account and this one is not either (so a second line must complete exactly one locked + one other).
   - L1 and L3 unchanged.
7. **`CREATE OR REPLACE app.check_manual_entry()`** (0053), from 0053's body:
   - S1, R1, L0's entry rule, D1, C1: the hand set gains `'adjustment'`.
   - O1: the non-3100 line may also be on a locked account (as L4).
   - **F1 (new, `opening`)**, 23514 `ledger account % opening balance is not before its feed`: the non-3100 line is on a locked account, and either no raw row exists for its custodial (any status) or `posting_date >= ` that minimum.
   - **A1 (new, `adjustment`)**, 23514 `journal entry % is not a reconciliation adjustment`: not exactly two lines, one on a locked account and one on `reconciliation_adjustments` `[P:D2: or the hand predicate]`, with opposite signs.
   - M1, O2 unchanged.
   - Reads `raw_transaction (provider_account_id, posted_date)` and `provider_account (custodial_account_id)` and `custodial_account (id, entity_id, account_type)`, all already granted to `poly_journal` (`0040:38, 42`; ARCH §3.2). **No new grant.** Reads under `poly_journal`'s `USING (true)` policies, never RLS (seceng on A2).
8. **`app.check_import_opening()`** (new definer, owner `poly_journal`, `SET search_path = ''`, no EXECUTE for any login role) `[P:A2]` on a new `CREATE CONSTRAINT TRIGGER journal_entry_47_import_opening AFTER INSERT ON public.journal_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`, ENABLE ALWAYS. Returns at once unless `source_ref = 'import'`. Refuses (23514, `raw transaction % is dated on or before its account's opening balance`) a draft's raw row of this entry whose `posted_date <=` the `posting_date` of a live `opening` entry (no reversal) with a line on that row's custodial's locked account. Serialises with the opening on the entity's counter lock, as O2 does (unmeasured; tested in §8).
9. Grants back as 0053: `CREATE` on `app` revoked from `poly_journal` at the end.

**Moved with it:** `definers.json` 131 → 132; `gate-check.sql` definers + `('app.check_import_opening()', 'poly_journal')`; `LEDGER_TRIGGERS` + `public.journal_entry:journal_entry_47_import_opening` (held equal by `drill-trigger-list.test.ts`); the catalog pins (prosecdef, owner, `tgenabled = 'A'`, no EXECUTE); the `prosrc` pin covering every text above in the four replaced and one new function; `pgtap/11_poly_app_grants.sql` (drop the revoked column rows) and `02_rls_catalog.sql` (drop the three policies); migration journal and snapshot; the closing step: every `tests/db` file once locally.

## 4. `@poly/ledger`

- **Writes** (`packages/ledger/src/manual.ts`, POLY-211 §2.1's step order, savepoint and `policyRefusal` unchanged):
  - `postAdjustment(tx, entityId, {custodialAccountId, direction: 'increase' | 'decrease', amount, postingDate, reason, offsetAccountId: string | null}) → {entryId, journalNumber}`. Step 5 resolves the locked account under the counter lock (none → `not_adjustable`), checks the offset (`null` → the `reconciliation_adjustments` account; else the hand predicate, `not_postable` + `line: 2`), then writes line 1 (locked) and line 2 (offset).
  - `postOpeningBalance` widens to a locked account; step 5 reads feed start and refuses `no_imports` / `before_feed`.
  - `correctManualEntry` takes `{kind: 'adjustment', direction, amount, postingDate, reason, offsetAccountId}`; the custodial account is the original's.
  - `LedgerInputError` gains `not_adjustable`, `no_imports`, `before_feed` (with `feedStart: string`).
- **Reads** (`manual-reads.ts`, `custodial.ts`, `chart.ts`; the journal-SQL lint keeps them in this package):
  - `manualEntries`/`ManualEntry.source` gains `'adjustment'`, plus `custodial: {id, name} | null` and `signedAmount` (line 1's `native_amount`) for an adjustment.
  - `EntryAccount` gains `systemKey: string | null` (picker texts per key, `#picker-*`).
  - `ChartRow` gains `canAdjust` (manager, a locked account, active) and `feedStart: string | null`; `canOpen` widens to locked accounts with `feedStart` set.
  - Custodial Accounts card (`custodial.ts`): per account `canAdjust`, `lockedAccountId`, `opening: {entryId, journalNumber} | null`, `feedStart`, `adjustments: {count, net, last: {date, reason} | null}` (live adjustments dated this calendar year UTC), `staged: {count, first: {date, payee, amount} | null}` (raw rows on its provider accounts with no posted draft).
  - `duplicateCandidates(tx, entityId, custodialAccountId, {date, direction, amount}) → {rawTransactionId, date, payee, amount, status: 'review' | 'posted', entryId | null, journalNumber | null}[]`, nearest date first, For review first on a tie, at most 3. `amount` is `raw_transaction.amount` as text with the bank's sign, for both statuses (`"-9.00"`); the page adds + or −.
- **`@poly/posting` (`list.ts`):** `ManualRow.source` gains `'adjustment'` with `custodial` and `signedAmount`; the For review row gains `adjustmentMatch: {entryId, journalNumber, date, amount} | null` (R10's rule, computed on read) and `beforeOpening: {journalNumber, date} | null` `[P:A2]`.

## 5. Routes (registry 38 → 39; `ERROR_CODES` 45 → 48; no new `LimitedAction`)

| Route | Change |
|---|---|
| `POST …/journal-entries` | body gains `{kind: 'adjustment', custodialAccountId, direction, amount, postingDate, reason, offsetAccountId: uuid \| null}` (strict); `{kind: 'opening', accountId, …}` accepts a locked account |
| `POST …/journal-entries/{entryId}/correct` | gains `{kind: 'adjustment', direction, amount, postingDate, reason, offsetAccountId}` |
| `GET …/custodial-accounts/{ca}/duplicates?date&direction&amount` (new) | manager; viewer 403; else 404; `{candidates}` as §4; rate limit `entry` (shared) |

Order, body cap, rate limit `entry`, 42501 re-read, log: as POLY-211. Log `entry_kind` enum gains `'adjustment'` (`packages/config/log.schema.json:54`); `line_count` 2.

| Status, code | Text |
|---|---|
| 422 `not_adjustable` | the unexpected-error text (the page offers Adjust balance only on a locked account) |
| 422 `no_imports` | the unexpected-error text (the page does not offer it, D7) |
| 409 `before_feed` + `feedStart` | ux's `before_feed` row, with the date from `feedStart` |
| others | POLY-211 §4 and Addendum 1, with "the adjustment" in the no-answer sentence |

`already_resolved` is not added (R11).

## 6. Every drawn state → route and data (63 states at `daf6206c`)

| States | Source |
|---|---|
| `#ca-menu`, `#ca-menu-opening-taken`, `#ca-menu-no-imports`, `#ca-menu-brokerage`, `#ca-viewer`, `#ca-empty` | Custodial card read (§4): `canAdjust`, `opening`, `feedStart` |
| `#chart-menu` | `chartTree` `canAdjust`, `canOpen`, `opening`, `feedStart` |
| `#adjust`, `#adjust-filled`, `#adjust-offset`, `#adjust-invalid`, `#adjust-posting`, `#adjust-brokerage` | client; `entryAccounts` for the offset picker `[P:D2]`; R4 for the line sides (`normalSide`) |
| `#adjust-pending` | card read `staged` |
| `#adjust-dup`, `#adjust-dup-posted` | `GET …/duplicates` |
| `#adjust-posted`, `#posted`, `#adjust-popover`, `#viewer-posted`, `#viewer-popover` | POST 201; `ManualRow` `source: 'adjustment'` |
| `#adjust-refused-role`, `-network`, `-unavailable` | POLY-211 §4 rows |
| `#opening`, `#opening-date-error`, `#opening-card`, `#opening-posting`, `#opening-posted`, `#opening-on-posted`, `#opening-popover` | card/chart read `feedStart`; POST `{kind: 'opening'}` |
| `#opening-refused-feed` | 409 `before_feed` |
| `#opening-refused-exists` | 409 `opening_exists` |
| `#for-review-mirror` | review row `adjustmentMatch` |
| `#for-review-before-opening` | review row `beforeOpening` `[P:A2]` |
| `#picker-obe`, `#picker-transit`, `#picker-gains`, `#picker-adjustments`, `#picker-linked` | `entryAccounts` `takes` + `systemKey` |
| `#dup-on-posted`, `#dup-popover`, `#review-match` | **§8 O1/O2** |
| `#ca-break` | **removed** (E1) |
| `#exceptions*`, `#resolve*`, `#resolved*`, `#paired*`, `#mispaired-popover`, `#unpair`, `#unpaired` (19) | **not built** `[P:D11]`; they move with the criterion to POLY-71 |

**Edits (ux-216, before the build):** E1 remove `#ca-break` and the "reconciliation figure" bullet: the bank's figure is not stored (lead's A1 pick), so the break cannot be drawn either. E2 drop "(Settings, default ±1 day)" for "within a day either side". E3 `[P:D1]` 7980 → 3200 in every text, with "an equity account" where the expense is named. E4 `[P:D11]` mark the resolve states "POLY-71" and drop Resolve transfer from `#adjust-popover`'s neighbours and the Correct entry list in § Words. E5 the spec's line "Correct entry … on … resolved transfers" (l.861) loses "and resolved transfers".

## 7. Who builds what

| Sub-issue | Owner | Builds | Paths |
|---|---|---|---|
| POLY-216c | ux-216 | §6 edits E1–E5; O1/O2 once picked | `docs/DESIGN/**` |
| POLY-216b | seceng-216 | conditions against this sha; the 0054 review (four replacement diffs against 0052/0053, one new definer, the revokes); SECURITY C-96, R-46 closure, §4.2.1 | `docs/SECURITY/**`, `process/cairn/reviews/POLY-216/**` |
| qa | qa-engineer | §8, red first; the seam (§4 DTOs) first | `tests/**`, `packages/*/src/*.test.ts`, `apps/web/src/**/*.test.ts`, `apps/web/tests/e2e/**` |
| backend | backend-lead | 0054 + meta; `packages/ledger/src/manual.ts`, `manual-reads.ts`, `custodial.ts`, `chart.ts`, `chart-types.ts`, `entry-sql.ts`, `index.ts`, `errors.ts`; `packages/posting/src/list.ts`; the two routes + the new GET; `apps/web/src/lib/api/schemas.ts`, `registry.ts`; `apps/web/openapi/openapi.json`; `packages/config/log.schema.json`; `packages/db/sql/definers.json`; `infra/postgres/gate-check.sql`; `infra/backup/restore-lib.sh`; `packages/tenancy/permission-matrix.json` (row `upload-csv-ofx` manager deny + note; the hand-entry note gains Adjust balance) | as listed |
| frontend | frontend-lead | Custodial card menu and details rows; Adjust balance dialog; opening on linked accounts; chart row menu; Posted adjustment rows and popover; For review mirror and before-opening lines; picker texts | `apps/web/src/**` except backend's files |
| POLY-216a | architect | pins review, build review, ARCH after green: §3.2 hand entries (marker, the CHECK, locked accounts, feed start), §3.2a, §3.6 (3200), §4.2a (adjustment route), §4.3 (resolve transfer → POLY-71) | `docs/ARCH/**` |

## 8. Open with ux-216 and the lead (one list; the lead picks each once)

| # | Point | Recommend |
|---|---|---|
| O1 | The persistent `possible duplicate` badge and **Dismiss possible duplicate** need stored state per entry (a table with RLS, grants, purge and export coverage). | **Not this loop**: the dialog warning (`#adjust-dup*`) and the For review mirror line (computed on read) carry the advice; `#dup-on-posted` and `#dup-popover` are not built. |
| O2 | **Match to that entry** links an import to an existing adjustment and posts nothing: a draft linked to a non-`import` entry, which D10/D11 and G5 refuse (POLY-211 A3), and an adjustment whose locked line would then stand for a bank row. | **Not this loop**: the mirror line's action is **Open that entry** (popover → Correct entry); Post keeps both. `#review-match` is not built. |

## 9. If a Principal's pick differs

- **D1 = expense 7980**: §3.3's row becomes (7980, expense, debit, parent the `living_expense` group); the collision check reads 7980; E3 drops. Nothing else.
- **D2 = 3200 only**: L5/A1 drop "the hand predicate"; `offsetAccountId` leaves the bodies; `#adjust-offset` is not built.
- **D7 = allowed with no import**: F1's "no raw row" branch drops; `no_imports` leaves; `#ca-menu-no-imports` is not built; R8 then carries the later-import case.
- **D8 = itemised history**: its own loop (new rules for `manual` lines on locked accounts).
- **D11 = keep resolve transfer**: this ruling does not cover it; it needs POLY-71's pair record first (≈ one more Full loop, inventory §c), and a ruling addendum.
- **D12 = step-up**: the three write routes call the step-up check before the body; `StepUpRequired` maps to the existing step-up answer; matrix cells gain step-up.
- **A2 = allowed or flagged**: §3.8's trigger and `beforeOpening` drop; `#for-review-before-opening` is not built.

## 10. Assertions that would pass a wrong build (qa: make each red on its fault)

1. "An adjustment posts" with the fixture's 3200 found by **number**: red only if the writer looks it up by `system_key` (plant a user account numbered 3200 in another entity).
2. Direction tested only on a checking account: a build that signs by class, not `normal_side`, passes. Test a card (`decrease` → debit the liability) and the POLY-211 Addendum 2 contra fixture.
3. The CHECK tested only as `poly_app`: also as superuser with `session_replication_role = replica` and with `DISABLE TRIGGER USER` → still refused.
4. The CHECK expression read by "refuses an unmarked entry" alone: also a reversal **carrying** `'import'` → refused, and a marker outside the four → refused.
5. F1 tested only with a date before the first row: test **equal** to feed start (refused) and the day before (passes), and a feed start set by an **unposted** row.
6. R8 tested only with a raw row strictly before the opening: test **equal** dates (refused) and the day after (posts). Test it as two connections held open (an opening and an import racing).
7. L5 tested only with two locked lines: also locked + 3100, locked + Cash in Transit, locked + another entity's account, 3200 + a hand account (no locked line), and a third line after two good ones under `SET CONSTRAINTS ALL IMMEDIATE`.
8. Revokes tested by "the worker still ingests": also each of the three INSERTs as `poly_app` with a **manager** session → 42501, and the `provider_category` column alone.
9. The duplicate read checked only for "finds the twin": also amount equal but direction opposite (none), ±2 days (none), another custodial (none), and a viewer → 403.
10. "Reason required" checked at the route only: also `postAdjustment` called directly with `''`, whitespace only, 501 code points and a control character → each `bad_text`, nothing sent. The database holds only `char_length(description) <= 500` (`0033:27`); no test may claim it refuses an empty reason.
11. The seed postcondition tested on an empty database only: plant a live entity holding 3200 before 0054 → the migration refuses with the exact text.
12. `chart-seed` count updated to 18 without checking the new row's class, side and parent.

## 11. Standing guards this trips (grep at `daf6206c`)

- `tests/layers/journal-sql.test.ts`: every new read in `packages/ledger/src`.
- `tests/layers/poly-211-unmarked-writers.test.ts`: unchanged; still green (no web import of `postEntry`).
- `packages/db/sql/definers.json` (131), `infra/postgres/gate-check.sql`, `infra/backup/restore-lib.sh:273` and `tests/db/drill-trigger-list.test.ts`.
- `tests/db/pgtap/02_rls_catalog.sql:56–59`, `tests/db/pgtap/11_poly_app_grants.sql:84–` (the revoked columns).
- `packages/tenancy/permission-matrix.json` row `upload-csv-ofx` (probes become manager deny) and the matrix test.
- `apps/web/src/lib/api/registry.test.ts` (38 → 39, openapi), `ERROR_CODES` (45 → 48), `packages/config/src/log.test.ts` (`entry_kind` enum).
- `tests/db/chart-seed.test.ts` (17 → 18); every test listing the closed keys (`chart.ts:21` `CLOSED_KEYS` and the eight test files that spell the list: `chart-routes`, `account-guard-app`, `chart-postable`, `posting-gates-db`, `posting-save`, `account-tree`, `account-routes`).
- **The CHECK:** 41 test files write unmarked entries (inventory §a.2). `tests/db/helpers/ledger.ts` `seedAccounts` gives accounts no parent and no tax tag, so a `'manual'` marker there fails L3: the helper moves its two accounts under `1100` and a tagged income category, and posts `'manual'`. Tests that need a line no marker admits (FX or zero-base lines: `ledger-tables.test.ts:75, 114, 139`; `ledger-posting.test.ts:34`'s `'src-1'`) take POLY-211 §7's containment (superuser, explicit BEGIN, the hand triggers disabled inside it, ROLLBACK in `finally`, serial group, an `afterAll` `tgenabled` pin), or change marker. The e2e fixtures `custodial-fixtures.ts:49` and `export-fixtures.ts:33` post an opening onto 3100 with no marker: they become `postOpeningBalance` calls (their accounts are locked accounts with no raw rows, so the fixture first inserts one raw row as superuser, dated after the opening).
- **Sizing (unmeasured):** the CHECK's fixture work is qa's largest item; I expect it to equal the rest of qa's work. The lead may want qa's own count before the build.

## Addendum 1: seceng's conditions (`seceng-conditions.md` @ `562774ee`)

Where this addendum differs from §0–§11, it governs. SC3–SC13 and seceng's §4 exemptions are accepted as written and bind the build.

**SC1 (accepted; §2's expression was wrong).** `source_ref IN (…)` is NULL on a NULL marker, and a CHECK passes on NULL, so §2 admitted exactly the unmarked entry it was for. The constraint is, exactly:
`ALTER TABLE public.journal_entry ADD CONSTRAINT journal_entry_marked CHECK (CASE WHEN reverses_entry_id IS NULL THEN source_ref IS NOT NULL AND source_ref IN ('import', 'manual', 'opening', 'adjustment') ELSE source_ref IS NULL END) NOT VALID;`
It is never NULL: each branch is a non-NULL boolean (`IS NOT NULL AND IN (…)` is FALSE on NULL, never NULL, because `IS NOT NULL` is FALSE first). §10.4 gains SC1's cases; the first assertion is a non-reversal with `source_ref` NULL, refused, shown red against §2's text.

**SC2 (accepted).** F1 gains a second clause. An opening on a locked account is refused (23514, F1's text) also when its `posting_date` is **on or after** the earliest `posting_date` of a live line already on that account: a line of an entry that is not a reversal, has no reversal, and is not itself an `opening`. This holds whatever the provider links say now, so unlinking and relinking moves nothing. It covers the reverse race of SC12: an import that commits first leaves a line that refuses the later opening. The read is the entity's own lines under `poly_journal`'s `USING (true)` policy, already granted. §10.5 gains SC2's test (import dated D, unlink, opening D+1 refused, D−1 commits).

**The other SCs.** Only SC10 changes a rule: the page calls `GET …/duplicates` at most once per field commit (blur or change of date, direction or amount) or Post press, never per keystroke. That binds frontend. SC3–SC9 and SC11–SC13 restate this ruling's rules as tests. No other number, code or text changes.

**What each adds (cases counted from `seceng-conditions.md` @ `562774ee`; files are new unless named).**

| SC | Tests (cases) | Fixtures / files touched |
|---|---|---|
| SC1 | 6 cases × 2 roles (`poly_app` manager; superuser in replica mode) = 12, plus 1 `pg_get_constraintdef`/`convalidated` pin | — |
| SC2 | 2 (D+1 refused, D−1 commits) | one unlink via `provider_account` UPDATE |
| SC3 | 4 × 42501, 1 ingest still inserts, 1 pgTAP list rewritten | `11_poly_app_grants.sql`, `02_rls_catalog.sql`; `per-entity-lock.test.ts:65`; matrix row `upload-csv-ofx` |
| SC4 | 8 L5 + 3 A1 + 1 inactive = 12 | — |
| SC5 | 4 markers × 5 closed accounts = 20, plus 3 (3200 inactive, re-parent, child) = 23 | — |
| SC6 | 1 `prosrc` pin over 5 functions; POLY-211's guard tests run unchanged | — |
| SC7 | 2 (restore with an unmarked row; insert refused after `--disable-triggers` restore) | `tests/infra/backup` |
| SC8 | 1 type test | `EntryInput` callers: 31 files (inventory §a.2) |
| SC9 | 1 viewer page-data test, with §10.10's 4 | — |
| SC10 | 1 log capture, 1 "typing sends nothing", with §10.9's 4 | — |
| SC11 | POLY-211's route cases run for 2 more kinds (adjustment, opening on a locked account) | the route test file, parametrised |
| SC12 | 2 races (both orders) + 1 catalog pin | — |
| SC13 | 2 (FORCE back on; a new entity holds 3200) | — |
| §2 CHECK | — | **41 files** writing unmarked entries (inventory §a.2), `tests/db/helpers/ledger.ts` `seedAccounts`, 2 e2e fixtures |

Total new cases ≈ 70 plus SC11's parametrised set (unmeasured until qa writes it).

## Addendum 2: the parent lock for system accounts and roots (`seceng-conditions.md` §12 @ `17dd0e3a`)

Accepted as defence in depth, not as a required control. 0054 gains item 3.10.
- **What:** `CREATE OR REPLACE app.refuse_custodial_reparent()` from 0050's body (`0050:154–168`). It keeps the custodian check and the tax-tag check, in that order, then adds a third: when `parent_id` changes and `OLD.system_key IS NOT NULL OR OLD.parent_id IS NULL`, raise 23514 `ledger account % is a system account; its parent cannot change`. It stays invoker and ENABLE ALWAYS (`ledger_account_40_parent_lock`, 0036); its trigger is unchanged.
- **Why:** no login role can move an account: `poly_app` holds no UPDATE on `parent_id` (revoked at `0050:138`). The owner and a superuser can. The lock keeps a seeded tree a tree against those paths. Without it, a root moved under its own descendant (3000 under 3200) would leave the recursive `up` walks of `journal_line_postable` and `chartTree` with no root, and the move writes no audit row (`_50_audit_account_upd` fires on `name, inactive_at` only).
- **Not changed:** the lock does not touch hand-added accounts. Whether a manager may move one is POLY-212's.
- **Tests (qa):** 6 cases.
  - As `poly_app` manager: move 3200 → 42501 at the grant (`permission denied for table ledger_account`), which pins `0050:138`.
  - As superuser, with the exact 23514 text: move 3200, 3100 and the root 3000 (refused); and the same move of 3200 under `session_replication_role = replica` (refused).
  - As superuser: move a hand-added equity account (passes); `SET parent_id = parent_id` on 3200 (passes, since `parent_id` is unchanged).
  - The `prosrc` pin covers the new text. Fixtures: none move a system or root account (`chart-shape.test.ts:155–181` and `custodial-ledger.test.ts:70–114` move categories and custodian sub-accounts).
- **Counts:** replaced functions in 0054 go from 4 to 5. SC6's diff list gains 0050 for this one. Nothing else changes.
