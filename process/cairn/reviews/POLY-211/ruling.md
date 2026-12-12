# POLY-211 ruling: journal entries by hand (architect)

Against the tree at `5b486784` (design `docs/DESIGN/styled-screens/journal-entry.html`, spec § Journal entries by hand, flow 5.22) the designer's answers to the inventory (comment on POLY-211.md @ `5b486784`), and the inventory (`inventory.md` @ `231fad3c`). Counts were taken at `5b486784`. Error codes and texts in this file are exact; tests take them from here.

## 0. In one paragraph

A hand entry is a normal journal entry carrying a marker: `source_ref = 'manual'` for New entry, and `'opening'` for Set opening balance. Both are written by three new `@poly/ledger` functions behind two new routes. A new deferred check, `journal_entry_45_manual` (migration 0053), holds the hand-entry rules in the database for any entry with either marker. Rules held: the hand predicate (the one postable predicate, less the securities accounts under 1200 and 1300) on every line, Opening Balance Equity only in an opening entry, one live opening balance per account, the account's currency, no date after tomorrow (UTC), and a correction keeps its original's marker and needs a reversal. A hand entry appears on the Posted tab as one row with a Journal ID popover, which carries Correct entry. Who posted it is the existing stamped `actor_id`, so no new column is added.

## 1. The points, each answered once

Architect's points (A1 to A11, inventory §9) and the designer's (D1 to D9, comment on POLY-211.md @ `7bf74260`):

| # | Answer |
|---|---|
| A1 (and D-scope) | **Where an entry is seen.** On the Posted tab, as the design draws (`#posted`). Each live hand entry is one row with `kind: 'manual'`; the original and its reversal fold into the corrected row. The Journal ID popover is built for manual rows in this loop (§6). The General Ledger's Journal entries tab and the register stay POLY-206's. |
| A2 = D1 | **Picker accounts: the hand predicate**, which is the one postable predicate (`postableAccounts`, ARCH §3.2) AND `(nature_class IS NULL OR nature_class NOT IN ('fixed_income', 'marketable'))`. A child carries its nature parent's class (shape guard R6, `0052:92–100`), so this removes everything under 1200 and 1300, as the design draws (5b486784): a securities line needs its lot (G7), and no lot exists before POLY-67. So there is no custodial account, no Opening Balance Equity, no Cash in Transit, no 4100/4200, no 7990 and no inactive account; Suspense is listed. It is the design's "not listed" outcome. |
| A3 | **Duplicate warning and Match to that entry:** out of this loop. With custodial accounts unlisted, no hand line can name a custodial account, so the duplicate warning has nothing to compare. Match needs new draft-link rules (D10, D11). The spec's sentence "The potential-duplicate warning … applies where a line names a custodial account" is removed from § Journal entries by hand. |
| A4 = D2 | **Opening balance:** its own route and marker (`'opening'`); it is a person's entry, stamped with their `actor_id` (the stamp refuses any other kind; no "system entry"). Accounts: asset or liability accounts on the postable predicate, as drawn. An asset is debited and 3100 credited; a liability is the other way round (`#opening`, `#opening-loan`). The description is `Opening balance · {account name}`, the account's name at posting (the payee cell, 5b486784); it is not rewritten on a rename. |
| D3 | **One live opening balance per account**, held in the database (§3, O2). Both drawn outcomes stay: `#menu-opening-taken` and `#opening-refused`. An account that already has entries may take one. As of need not come before them, and the help text "should" stays advice, never checked. |
| A5 = D7 | **Correct entry:** for manual and opening entries only; an imported entry offers none in this loop. The reversal takes the original's date; the corrected entry's date, description and lines are editable; both post or neither. **No reverse-only action** (the route requires a replacement). The correction of an opening balance opens Set opening balance as **Correct opening balance**: the amount and As of are editable, and the account is fixed. That needs three new states (§5). Correct entry is offered on a hand entry, an opening balance and a corrected entry (the live end of a chain). |
| A6 | Covered by A5: no empty replacement. |
| A7 | **Reversal description:** `Reversal of JE-000232` (the original's Journal ID, `formatJournalId`), replacing `Reversal of <uuid>` for every new reversal (closes POLY-189 F5). Existing rows are untouched. |
| A8 = D8 | **Amounts:** Debit and Credit columns, one side per line; the API takes `{side, amount}` with `amount` matching `^[0-9]{1,14}(\.[0-9]{1,2})?$` and above 0 (`lineAmountOk`, the import's rule). Currency is the account's (USD for every account today), base = native, no rate. |
| A9 = D4, D8 | **Bounds:** 2 to 50 lines. The date is a calendar date and **not after today**. The server refuses a date later than its UTC date plus one day (the slack covers every time zone), and the page caps the date field at the person's local today. There is no earliest date and no closed period (`posting_date_allowed` stays the hook). The description is required: 1 to 500 characters, not only whitespace, no control or bidirectional character, refused and never trimmed or cut. A line memo is optional, with the same rule. |
| A10 = D9 | **Who posted:** `journal_entry.actor_id`, stamped by the database (SECURITY A-5). There is no new column. A manager reads the name (`app.my_entity_members()`) or "A former member"; a viewer reads "A manager" (POLY-191 decision 10). |
| A11 | A user-made equity account named "Retained earnings" stays allowed in this loop: nothing double-counts (§9). The designer recommends refusing the name at Add account; that changes POLY-210's create and rename, so it goes to the lead as Q4. |
| D5 | Codes in §4, one per row of the spec's refusal table. |
| D6 | **Picker data:** a new ledger read, `entryAccounts` (§2.2), on both pages for a manager: every non-root account with its class and why it takes no entries. |

## 2. `@poly/ledger` (new module `packages/ledger/src/manual.ts`, exported from `index.ts`)

### 2.1 Writes

Every write runs on the caller's `withSession` transaction (READ COMMITTED), in this order:

1. shape;
2. role;
3. date;
4. **the entry row** (the stamp takes the entity's counter lock);
5. the account checks, which now read under that lock;
6. the lines.

Step 5 after step 4 makes the account reads and the opening-balance check serialize with any concurrent posting and with the lifecycle trigger's L3 lock. A refusal at step 5 rolls back the entry row: no number is used.

- `postManualEntry(tx, entityId, {postingDate, description, lines: ManualLine[]}) → {entryId, journalNumber}`.
  - `ManualLine = {accountId, side: 'debit' | 'credit', amount, memo: string | null}`.
  - `source_ref = 'manual'`. Debit is a positive `native_amount`, credit a negative one; `base_amount = native_amount`; `fx_rate` null; `currency` is the account's.
- `postOpeningBalance(tx, entityId, {accountId, postingDate, amount}) → {entryId, journalNumber}`.
  - `source_ref = 'opening'`, description `Opening balance · {account name}` (A4).
  - Asset: line 1 debits the account, line 2 credits 3100. Liability: line 1 debits 3100, line 2 credits the account.
  - 3100 is found by `system_key = 'opening_balance_equity'`. If it is missing, that is a plain `Error` (a 500): 0050's postcondition and the remove and inactive guards make it unreachable.
- `correctManualEntry(tx, entityId, entryId, body) → {reversal: {entryId, journalNumber}, replacement: {entryId, journalNumber}}`.
  - `body` is `{kind: 'entry', postingDate, description, lines}` or `{kind: 'opening', postingDate, amount}`; the kind must match the original's marker.
  - It writes the reversal (description per A7, `source_ref` null, dated as the original), then the replacement with the original's marker and the same step-5 checks.
  - For an opening balance, the account is the original's non-3100 account.
  - It shares the reversal code with `correctEntry`, which gains the A7 text.
- Constants: `MANUAL_MAX_LINES = 50`; the amount pattern of A8.
- Errors:
  - `LedgerRefused` (404).
  - New `LedgerForbidden` (`code: 'forbidden'`, 403).
  - `LedgerInputError` gains the codes `inactive_account`, `not_postable`, `future_date`, `already_corrected` (exists), `opening_exists`, `not_correctable`, and two optional fields: `line` (1-based) and `journalNumber`.
  - 23505 on `journal_entry_reverses_entry_id_key` is caught and rethrown as `already_corrected`.

| Step | Refusal | Code |
|---|---|---|
| 1 | fewer than 2 or more than 50 lines; base amounts do not sum to zero | `too_few_lines` / `too_many_lines` / `unbalanced` |
| 1 | a description or memo breaks A9; an amount breaks A8; a date that is not a calendar date | `bad_text` / `bad_amount` / `bad_date` |
| 2 | malformed entity id, not a member, a locked seat | `LedgerRefused` |
| 2 | a member below manager | `LedgerForbidden` |
| 3 | `postingDate > (statement_timestamp() AT TIME ZONE 'UTC')::date + 1`, read in step 2's query | `future_date` |
| 2 (correct) | the original is unknown, another entity's, or malformed | `LedgerRefused` |
| 2 (correct) | the original is not `manual` or `opening`, is a reversal, or the body's kind differs | `not_correctable` |
| 2 (correct) | the original already has a reversal (and the 23505 race) | `already_corrected` |
| 5 | a line's account is not in the entity's chart, or `takes` is `kept`, `custodial` or `securities`; for an opening balance, also a class other than asset or liability | `not_postable` + `line` |
| 5 | a line's account is inactive | `inactive_account` + `line` (checked before `not_postable` for the same line; the first failing line in line order wins) |
| 5 (opening) | a live opening entry already has a line on the account | `opening_exists` + `journalNumber` |

### 2.2 Reads (the journal-SQL lint keeps them here)

- **`entryAccounts(tx, entityId) → EntryAccount[]`**: `{id, number, name, path, class: 'asset' | 'liability' | 'equity' | 'income' | 'expense', takes: 'yes' | 'inactive' | 'custodial' | 'securities' | 'kept'}`.
  - It covers every account with a parent, in number order (`COLLATE "C"`).
  - `takes` is decided in this order: custodial if `custodial_account_id` is set; else inactive if `inactive_at` is set; else securities if `nature_class` is `fixed_income` or `marketable`; else `yes` if the account is on the postable predicate; else `kept`.
  - **Parity:** the `yes` set equals `postableAccounts`' set less the `securities` accounts, and equals the accounts on which a `manual` line commits (K2.3 extended).
  - Also: `PostableAccount.class` widens to the same five values (inventory §4).
- **`manualEntries(tx, entityId, {limit, focus?}) → ManualEntry[]`** and **`manualEntryCount(tx, entityId) → number`**.
  - The rows are live hand entries: `source_ref IN ('manual', 'opening')`, `reverses_entry_id IS NULL`, and no reversal points at them.
  - Order: newest `posting_date`, then highest `journal_number`. At most `limit` rows, plus the entry named by `focus` when it is a live hand entry of the entity (anything else adds nothing).
  - Each row: `{entryId, journalNumber, postingDate, description, source: 'entry' | 'opening', amount (the sum of debits, 2 decimals), currency, actorId, postedAt (ISO, UTC), lines: {accountId, side, amount, memo, path, number}[], trail: TrailEntry[]}`.
  - `trail` runs from the newest earlier entry to the first: each replaced original and its reversal, `{journalNumber, role: 'original' | 'reversal', postingDate, actorId, postedAt, lines}`. It is empty for an entry never corrected.
- **`correctionOf(tx, entityId, entryId) → {actorId, postedAt} | null`**: the reversal of an entry, for the `already_corrected` answer. It is read in a second transaction after the refusal.
- **`chartTree`** gains, per account:
  - `canEnter` (manager, and on the predicate);
  - `opening: {entryId, journalNumber} | null` (the live opening entry with a line on it);
  - `canOpen` (`canEnter`, class asset or liability, and `opening` null).

### 2.3 `@poly/posting` (`list.ts`, `checks.ts`)

- **`PostedRow` gains `kind: 'imported'`, and a new `ManualRow`** joins it: `{kind: 'manual', entryId, journalNumber, postedDate, description, source, amount, currency, postedAt, postedBy: PostedBy, lines, trail (with postedBy in place of actorId), corrected: boolean}`. `ReviewList.posted` becomes `(PostedRow | ManualRow)[]`.
- **`reviewList` merge:**
  - It reads up to `POSTED_LIMIT` (100) imported rows as today, and up to 100 manual rows.
  - It sorts the union by: `postedDate` descending, journal number descending as an integer, then description/payee and amount as `presentOrder`, then `entryId`/`rawTransactionId`.
  - It keeps the first 100 rows plus any further row that shares a journal number with a kept row.
- **`?entry=<entryId>`** focuses a manual row as `?posted=` does an imported one (P1 holds: a malformed or foreign id adds nothing).
- `counts.posted` = imported posted rows + `manualEntryCount`.
- `ReviewList` gains `entryAccounts` (a manager's; `[]` for a viewer).
- A viewer's manual rows carry `postedBy: {kind: 'manager'}` and no actor id (D54).

## 3. Migration 0053: yes (`0053_manual_entry.sql`, custom, one file)

**No statement reads or changes an existing row.** The file holds one `CREATE FUNCTION`, one `CREATE CONSTRAINT TRIGGER`, `ENABLE ALWAYS`, and the grants and revokes. There is no backfill, no constraint validation and no UPDATE. The trigger fires on INSERT only.

- **`app.check_manual_entry()`**: `SECURITY DEFINER`, owner `poly_journal`, `SET search_path = ''`, no EXECUTE for any login role.
- **Trigger:** `CREATE CONSTRAINT TRIGGER journal_entry_45_manual AFTER INSERT ON public.journal_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`, then `ENABLE ALWAYS`.
- **No line trigger:** lines cannot join an entry after its own transaction (open-entry and chain guards), so the entry's commit-time check sees every line.
- **Body, in order** (each raise is 23514, text exact; `%` is the uuid):

| # | Applies to | Refuses | Text |
|---|---|---|---|
| S1 | any entry with `replaces_entry_id` | the original's marker is `manual` or `opening` and this entry's marker differs (either way round) | `journal entry % does not keep the source of the entry it replaces` |
| R1 | the same | the original's marker is `manual` or `opening` and the original has no reversal (POLY-189 U2, for hand entries) | `journal entry % replaces an entry that is not reversed` |
| — | | anything else with a marker other than `manual` or `opening` returns here | |
| D1 | `manual`, `opening` | `posting_date > (statement_timestamp() AT TIME ZONE 'UTC')::date + 1` | `journal entry % is dated after today` |
| C1 | `manual`, `opening` | a line whose currency differs from its account's, or `base_amount <> native_amount`, or `fx_rate` not null | `journal entry % has a line outside its account's currency` |
| M1 | `manual` | a line on an account off the hand predicate (the exact P1 predicate, `0052:273–279`, with no custodial exemption, AND `(a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable'))`) | `journal line posts to account %, which takes no postings` (the existing text; `%` = account id) |
| O1 | `opening` | not exactly two lines, or not exactly one on the entity's `opening_balance_equity`, or the other line not on an asset or liability account on the hand predicate | `journal entry % is not an opening balance` |
| O2 | `opening` | another `opening` entry of the entity, with no reversal, has a line on the same account | `ledger account % already has an opening balance` |

- **Serialization (unmeasured, tested in §8):** two concurrent opening balances on one account serialize on the counter lock taken by the stamp. Under READ COMMITTED, each statement of the deferred function takes a new snapshot, so the second commit's O2 sees the first.
- **Moved with it:**
  - `packages/db/sql/definers.json`: 129 → 130.
  - `infra/postgres/gate-check.sql` `definers` list: + `('app.check_manual_entry()', 'poly_journal')`.
  - `LEDGER_TRIGGERS` (`infra/backup/restore-lib.sh`, from l.273, held equal to `pg_trigger` by `tests/db/drill-trigger-list.test.ts`): + `public.journal_entry:journal_entry_45_manual`.
  - The catalog pins (prosecdef, owner, `tgenabled = 'A'`, no EXECUTE).
  - A `pg_proc.prosrc` pin that the function carries each of the seven texts above (POLY-189's pin, for this function).
  - The migration journal and snapshot.
  - The closing step: every `tests/db` file once locally (DECISIONS l.1438).

## 4. Routes (registry 34 → 36; `ERROR_CODES` 38 → 45; `LimitedAction` 15 → 16)

| Route | Body (strict) | Answers |
|---|---|---|
| `POST /api/v1/entities/{id}/journal-entries` | `{kind: 'entry', postingDate, description, lines: ManualLine[2..50]}` or `{kind: 'opening', accountId, postingDate, amount}` | 201 `{entryId, journalNumber}` |
| `POST /api/v1/entities/{id}/journal-entries/{entryId}/correct` | `{kind: 'entry', postingDate, description, lines[2..50]}` or `{kind: 'opening', postingDate, amount}` | 201 `{reversal: {entryId, journalNumber}, replacement: {entryId, journalNumber}}` |

The order is the one the existing posting route uses: body (`readBody`), rate limit (`limit('entry', …)`), then the entity id (malformed → 404), then one `withSession`. The new action `entry` has 60 per account per minute (`POSTING_PER_ACCOUNT`), and both routes share it. A 500 is logged `web.error {type, code}`; success logs `journal.manual_posted {entity_id, kind, line_count}` or `journal.manual_corrected {entity_id, kind}`. Neither carries an amount, a description or an account.

New `ERROR_CODES`: `unbalanced`, `inactive_account`, `not_postable`, `future_date`, `already_corrected`, `opening_exists`, `not_correctable`. Error bodies stay `{code}`, with these additions only (seceng to condition):
- `{code: 'inactive_account' | 'not_postable', line: int}`;
- `{code: 'opening_exists', journalNumber: string}`;
- `{code: 'already_corrected', by: PostedBy, at: ISO string}`.

| Status, code | From | Page text (New entry and Correct entry) |
|---|---|---|
| 400 `invalid` | schema, `bad_text`, `bad_amount`, `bad_date`, `too_few_lines`, `too_many_lines` | **Not posted.** An entry needs 2 to 50 lines whose debits and credits match. Check the lines, then try again. (Set opening balance: the unexpected-error text) |
| 422 `unbalanced` | `unbalanced` | **Not posted.** An entry needs 2 to 50 lines whose debits and credits match. Check the lines, then try again. |
| 422 `inactive_account` | step 5 | **Not posted.** {number} {name} was made inactive after this form opened, so nothing was saved. Choose another account for line {line}. Line help: "Inactive: it takes no new entries. Choose another account." |
| 422 `not_postable` | step 5 | **Not posted.** {number} {name} can't take entries by hand, so nothing was saved. Choose another account for line {line}. Line help: "Can't take entries by hand. Choose another account." |
| 422 `future_date` | step 3 | **Not posted.** The date is after today. Choose today or an earlier date. |
| 403 `forbidden` | `LedgerForbidden`; also the stamp's 42501 row-policy text (a role lost mid-request) | **Not posted.** You're no longer a manager in {entity}, so nothing was saved. An owner can tell you why. |
| 404 `not_found` | `LedgerRefused`, a malformed id | **Not posted.** {entity} isn't available to you now, so nothing was saved. Close to reload the page. |
| 409 `already_corrected` | correct | **Not posted.** {who} corrected {journalId} at {time}, so it can't be corrected again and nothing was saved. Close to see the latest entry. ({who} is the member's name; "Another manager" for `former`) |
| 409 `opening_exists` | opening, or its correction | **Not posted.** {number} {name} got an opening balance from another manager after this opened, {journalId}, so nothing was saved. To change it, use Correct entry on that entry. |
| 422 `not_correctable` | correct | the unexpected-error text (the page never offers it) |
| 429 `too_many` | rate limit | **Not posted.** Too many requests in the last minute. Wait a minute, then try again. |
| 500 | anything else | **Not posted.** Something went wrong on our side, so nothing was saved. Try again, and reload the page if it happens again. |
| no answer | network | **Not posted.** The server didn't answer, so nothing was saved. Try again. |

In Set opening balance, `inactive_account` and `not_postable` drop the last sentence ("Choose another account…") and are Close only. Every other text is as above.

**Changed from the design:** the `not_postable` text. Under the predicate no account stops taking hand entries because "an account was added under it" (a parent category stays postable, POLY-65 Addendum 1 (b)), so that clause is wrong.

## 5. Every drawn state → route and data (41 states at 5b486784; three added, five edits)

| State | Source |
|---|---|
| `#posted-tab`, `#for-review` | `reviewList` (manager: `canPost`); New entry shown when `canPost` |
| `#menu` | `chartTree` `canEnter`, `canOpen` |
| `#menu-opening-taken` | `chartTree` `opening.journalNumber`, `canOpen` false |
| `#viewer` | `reviewList` for a viewer: manual rows, `postedBy` `manager`, no New entry |
| `#new`, `#new-from-account` | client; `entryAccounts` (Transactions: `ReviewList.entryAccounts`; General Ledger: the loader adds `entryAccounts` for a manager) |
| `#picker` | `entryAccounts` with `takes = 'yes'` |
| `#picker-inactive`, `#picker-kept` | `entryAccounts` `takes` = `inactive` / `kept`; `custodial` and `securities` give the texts of edit 5 and the drawn custodial text |
| `#in-progress`, `#unbalanced`, `#invalid-amount`, `#no-description`, `#balanced`, `#fifty`, `#discard`, `#posting` | client (the A8 and A9 rules, mirrored) |
| `#posted` | POST `journal-entries` 201, then `invalidate` + `?entry=<entryId>`; toast View opens the popover |
| `#refused-inactive`, `#refused-not-postable`, `#refused-role`, `#refused-unavailable`, `#refused-date` | §4 rows |
| `#refused-network` | client |
| `#popover`, `#viewer-popover`, `#corrected-popover` | `ManualRow` (legs, `postedBy`, `postedAt`, `corrected`, `trail`); Correct entry when `canPost` |
| `#correct-unchanged`, `#correct`, `#correct-posting` | client, from the `ManualRow` |
| `#corrected` | POST `…/correct` 201; row = the replacement (`corrected: true`) |
| `#correct-refused` | 409 `already_corrected` |
| `#opening`, `#opening-loan`, `#opening-invalid`, `#opening-posting` | `chartTree` row (class); client |
| `#opening-posted` | POST `journal-entries` `{kind: 'opening'}` 201; View → `/transactions?entry=<entryId>` |
| `#opening-on-posted` | `ManualRow` with `source: 'opening'` |
| `#opening-refused` | 409 `opening_exists` |
| `#added-offer` | the Add account answer plus the class the form sent |

**Edits (ux-designer, before the build):**
1. `#popover`, `#viewer-popover`, `#corrected-popover`: drop **Open in General Ledger**; it has no target until POLY-206, which adds it back. The note "all three show in the General Ledger" already reads "the entry's history shows all three" in the dialog (5b486784); the spec's § Correcting a posted entry follows.
2. `#corrected`: View opens the corrected entry's popover on Posted, not the General Ledger.
3. `#refused-not-postable`: the §4 text.
4. The spec's refusal table: remove "The entry being corrected no longer exists or isn't visible" (a member never loses sight of an entry: the journal is append-only and same-entity, so the only 404 is the entity's, and it takes the entity's text) and "Set opening balance: the entity's books lack Opening Balance Equity" (unreachable, §2.1; a 500 with the unexpected-error text).
5. The picker's search texts gain two (exact):
   - kept, other than 3100: "Nothing to choose for "{query}". {number} {name} is kept by the books, so it takes no entries by hand." (3100 keeps its drawn text, which points to Set opening balance.)
   - securities: "Nothing to choose for "{query}". {number} {name} holds securities, whose entries come with their lots, so it takes no entries by hand."

**Added (ux-designer):** `#opening-popover` (the popover of `#opening-on-posted`'s row, with Correct entry); `#opening-correct` (Correct entry on an opening balance: titled "Correct opening balance", subtitle "Opening balance · {date} · posted by {actor} · Corrects {journalId}", the Balance and As of fields pre-filled, the account fixed, the reversal note as Correct entry's, and **Post correction** `aria-disabled` until the amount or the date differs); `#opening-corrected` (its toast, as `#corrected`).

**Removed:** no state. No outcome drawn both ways loses: D1 was drawn as ruled, and D3 and D4 rule for the states drawn "only if". Two refusal-table rows go (edit 4).

## 6. Pages (frontend)

- **Transactions:**
  - New entry on both tabs (`canPost`).
  - `PostedList` draws `kind: 'manual'` rows: the source line, "N lines" over the account names, the amount, Journal ID, and the Corrected badge when `corrected`.
  - The Journal ID of a manual row opens the popover (non-modal, focus returns, Esc). An imported row's Journal ID stays as today (Q2).
  - The loader passes `?entry=`.
- **General Ledger:** the actions menu items from `canEnter` and `canOpen`, the New entry and Set opening balance dialogs, and the Add account toast's action.
- One shared dialog component for New entry and Correct entry; one for Set opening balance and Correct opening balance.
- Requests go through `apps/web/src/lib/transactions/requests.ts` (or a sibling `lib/journal/`); no dialog imports `@poly/posting` root (D56).
- Tokens only (`tokens.test.ts`).

## 7. Permission matrix and SECURITY

- **Matrix:** row `post-split-group-correct` (`packages/tenancy/permission-matrix.json:425–449`) stays with the same cells and probes. Its `note` becomes, exactly: `enforced by: G6: WITH CHECK app.has_role(entity_id,'manager') on journal_entry/journal_line, with the actor forced by trigger (C-23). Correct entry is a reversal plus a new entry and never an edit (C-21). The database re-checks G1, G2, G4 and G5 at commit for an import, and G1, G2 and journal_entry_45_manual for + New entry, Set opening balance and Correct entry.`
- **SECURITY:** §4.2.1 l.531 is seceng's text to align.
- **No step-up:** posting by hand matches posting an import (no step-up today).

## 8. Tests (qa; reds first, each refusal asserting status, code and the exact text above or the SQLSTATE and text of §3)

- **Routes:**
  - viewer → 403 `forbidden`; non-member, unknown entity and a locked seat → the same 404 `not_found`;
  - 1, 51 lines → 400; 2 and 50 → 201;
  - unbalanced → 422 `unbalanced`;
  - a date of today+2 (UTC) → 422 `future_date`, and today+1 → 201;
  - each `takes` kind at line 2 → 422 with `line: 2`;
  - a custodial account, 3100, 1500, 4100, a root and an account under 1300 → `not_postable`;
  - an inactive account → `inactive_account`;
  - a description of 500 characters → 201, 501 → 400; whitespace only → 400; a control character → 400;
  - rate limit at 61 → 429.
- **Opening balance:**
  - asset sides, liability sides;
  - an income account → `not_postable`;
  - a second opening → 409 `opening_exists` with the first's number;
  - two concurrent openings on one account → one 201 and one 409, with both connections held open across the race (not a sequential pair);
  - after Correct opening balance, the account still has exactly one live opening and `canOpen` stays false.
- **Correct:**
  - original reversed and replaced, numbers n+1 and n+2, reversal text `Reversal of JE-…`;
  - a second correct → 409 `already_corrected` with `by` and `at`;
  - two concurrent corrects → one 201 and one 409 (the 23505 path);
  - an imported entry, a reversal, a kind mismatch → 422 `not_correctable`;
  - a replacement on an account made inactive since → `inactive_account`.
- **Database (0053), each as `poly_app` under a session marker, writing raw SQL past the package:**
  - S1, R1, D1, C1, M1, O1, O2 each refused with its text;
  - a passing case for each;
  - an unmarked entry still governed only by the line trigger (pins the Q1 limit).
  - Plus the catalog and prosrc pins of §3, and parity: `entryAccounts` `yes` = `postableAccounts` = the accounts on which a `manual` line commits, over one fixture chart.
- **List:**
  - manual rows merge in order;
  - the 100 cut keeps groups;
  - `?entry=` on a foreign or malformed id adds nothing;
  - a viewer's manual rows carry no actor id;
  - `counts.posted` includes live manual entries;
  - the read issues no write.
- **Guards:** registry and openapi, `ERROR_CODES`, `LimitedAction`, `DB_AREAS` for the new `tests/db` files, `definers.json`, gate-check, `LEDGER_TRIGGERS`.
- **e2e:**
  - post a three-line entry, see it on Posted, open the popover, correct it, see the Corrected row;
  - set an opening balance from the chart;
  - a viewer sees no control.
  - The whole e2e suite runs once locally (new pages).

## 9. Criterion 6: how a year's income and expenses reach equity

**Ruled: computed on read, as recorded (DECISIONS 2026-12-10; ARCH §3.2 l.616).** No closing entry is posted. The balance sheet shows Retained earnings (income less expenses dated before 1 January) and Net income (the year to date) as computed lines; POLY-206 builds them. Manual entries do not change the answer, they strengthen it: a hand entry or a correction dated in an earlier year moves Retained earnings the next time the sheet is drawn, with no reopening. This loop adds no account, no job and no closing marker. If the Principal chooses posted closing entries instead, that is its own loop; it needs the Retained Earnings system account, a system poster, a fiscal-year setting and period locking (inventory §7). The lead holds the Principal's explicit yes.

## 10. Questions for the lead (the Principal's, each with my recommendation; the build proceeds on the recommendation unless the file says otherwise)

1. **The marker is the trigger's scope (risk).** 0053 binds the hand-entry rules to entries marked `manual` or `opening`. An entry inserted with no marker gets only today's line trigger, which admits a custodial account, 3100 and the gains accounts.
   - Who can reach that: only code inside `packages/ledger` (the journal-SQL lint keeps every journal statement there), or a direct database login as `poly_app`. No route or request can.
   - The stronger option: refuse any new non-reversal entry without a known marker. That touches every test and fixture that posts with no marker (44 files under `tests/`, `apps/web/tests/` and `packages/` name a journal insert or `postEntry`, 34 of them with no marker; seceng's count at `d62b25cc`, security-conditions §3).
   - **Recommend:** accept for this loop, with a ledger unit test that each exported writer sets a marker. File the database form on POLY-189.
2. **Journal ID popover on imported rows.** **Recommend:** out of this loop, with POLY-206 (its criterion 4). In this loop only manual rows open one, so a Journal ID is clickable on some Posted rows and not others until then.
3. **Future-dated entries.** Ruled refused (A9), the safer default, since a typed year would otherwise move every balance shown "as of today". This is a product choice the Principal may reverse; reversing it deletes D1, the `future_date` row and `#refused-date`.
4. **An equity account named "Retained earnings" or "Net income".** The designer recommends refusing those names at Add account and rename ("The balance sheet works out Retained earnings on its own. Choose another name."). **Recommend:** not in this loop. It changes POLY-210's create and rename (`chart.ts`), and the clash appears only once POLY-206 draws the computed lines, so it goes on POLY-206 to settle beside them.

## 11. Who builds what

| Sub-issue | Owner | Builds | Paths |
|---|---|---|---|
| POLY-211c | ux-designer | §5 edits 1–5 and the three added states | `docs/DESIGN/**` |
| POLY-211b | seceng | conditions against this sha; the 0053 review; SECURITY §4.2.1 | `docs/SECURITY/**`, `process/cairn/reviews/POLY-211/**` |
| POLY-211f | qa-engineer | §8, red first; the seam (`entryAccounts`, `ManualRow`, the two DTOs) first | `tests/**`, `packages/*/src/*.test.ts`, `apps/web/src/**/*.test.ts`, `apps/web/tests/e2e/**` |
| POLY-211d | backend-lead | 0053 + meta; `packages/ledger/src/manual.ts`, `index.ts`, `errors.ts`, `reads.ts`, `chart.ts`, `chart-types.ts`; `packages/posting/src/list.ts`, `checks.ts`; the two routes; `apps/web/src/lib/api/schemas.ts`, `registry.ts`, `posting.ts` (or a sibling); `apps/web/openapi/openapi.json`; `apps/web/src/lib/server/rate-limit.ts`; `packages/db/sql/definers.json`; `infra/postgres/gate-check.sql`; `infra/backup/restore-lib.sh`; `packages/tenancy/permission-matrix.json` (the note) | as listed |
| POLY-211e | frontend-lead | §6: `apps/web/src/routes/transactions/+page.server.ts`, `general-ledger/+page.server.ts`, both pages, `apps/web/src/lib/transactions/**` (PostedList, the popover, the dialogs), `apps/web/src/lib/accounts/**` (menu, toast) | `apps/web/src/**` except the backend's files |
| POLY-211a | architect | the pins review, the build review, ARCH after green: §2.4 DTOs, §3.2 (the marker, 0053, one opening per account), §3.2a (the manual-entry paragraph, G7's note for hand lines), §4 routes | `docs/ARCH/**` |

Order: ux edits and seceng's conditions in parallel; then qa's seam and reds; then the builders. Backend pushes first (the DTOs the pages read).

## Addendum 1: seceng's conditions (`security-conditions.md` @ `76ca385d`), all twelve

Where this addendum differs from §0–§11, this addendum governs.

**SC1 (blocker): ruled, form (b), as a line guard that needs no "has it run" state.**
- The rules that depend on a line move to a new `BEFORE INSERT` row trigger, so `SET CONSTRAINTS` cannot move them. The trigger is `journal_line_13_manual` → `app.check_manual_line()`: definer, owner `poly_journal`, `SET search_path = ''`, ENABLE ALWAYS. It sorts after `_12_postable` and before `_15_chain_guard`.
- It reads the line's entry once (`source_ref`, `reverses_entry_id`, by `(entity_id, id)`); if no entry is found, it returns `NEW` (the foreign key answers). Then, in order, each 23514:

| # | When the line's entry is | Refuses the line if | Text |
|---|---|---|---|
| L0 | marked `manual` or `opening`, with `reverses_entry_id` set | always | `journal entry % is a reversal and carries a hand-entry marker` |
| L1 | a reversal (SC2) | the original has no line with this `line_no` whose account, currency and `fx_rate` are equal and whose amounts are this line's negated | `journal entry % does not mirror %` (the existing text; entry, original) |
| L2 | marked | C1 fails for this line | `journal entry % has a line outside its account's currency` |
| L3 | `manual` | no account row on the hand predicate exists for this line (`NOT EXISTS`, entity-scoped, SC4.3) | `journal line posts to account %, which takes no postings` |
| L4 | `opening` | the entry already has two lines; or this line is on neither 3100 nor an asset or liability account on the hand predicate; or it repeats the side the entry's existing line already holds (3100 twice, or two non-3100 lines) | `journal entry % is not an opening balance` |

- **Why the early fire is then harmless.** Every line passes L0 to L4 when it is inserted. An `opening` entry fired early over two valid lines can take no third line (L4). Fired early over fewer, O1 refuses it at once.
- The entry-level `journal_entry_45_manual` keeps S1, R1, D1, O1, O2, and C1 and M1 as a commit backstop. It gains L0's rule over the entry itself.
- **No "fired" flag exists** for `_45`, and none is needed.
- **Order under `SET CONSTRAINTS ALL IMMEDIATE`:** a bad line added after the early fire is refused by `_13` with L2/L3/L4's text, because it sorts before `_15_chain_guard`. A good line is refused by `_15` with `journal entry % is chained` (42501). qa asserts the refusal of each.
- **Cost (unmeasured):** one primary-key read of the entry per line, for every line, imports included. The guard is qa's POLY-200 harness, case (b) (one entry of 200 lines): the 0053/0052 ratio of the five-round middle values must be ≤ 1.05.
  - **Over 1.05:** the builder drops the read from `_13` and instead takes `source_ref` and `reverses_entry_id` in the read `journal_line_10_open_entry` already makes. That is a `CREATE OR REPLACE` from 0034's body, passing them to `app.check_manual_line` called from there. seceng reviews that diff. No re-ruling.

**SC2: folded into 0053 as L1.**
- Cost: one branch in the same trigger, plus a read of the original's line only for reversal lines (one per reversal line; only corrections write them).
- Reason to fold: 0053 is open, this loop makes reversals routine, and the extra pair of SC2 is refused at insert.
- The deferred mirror check `_30` stays: it still proves every original line is present.

**SC3: accepted.**
- L0, and the same rule at `_45`.
- S1's *Applies to* becomes: any entry with `replaces_entry_id` where the original's marker *or* this entry's is `manual` or `opening`. The rule: the two markers are equal, or the S1 text.

**SC4, SC5, SC6, SC8, SC10, SC12: accepted as written.**
- SC5: 0053 grants `poly_journal` `SELECT (currency)` on `ledger_account` and nothing more.
- SC8: `correctionOf` runs as the caller; if it reads nothing, the answer is 409 `{code: 'already_corrected'}` alone.

**SC7: posts once, ruled in two parts; the request key goes to the lead as Q5.**
1. Post entry, Post opening balance and Post correction are disabled synchronously on first activation, before any `await`, for Enter as well as a click, until the answer.
2. The no-answer text, replacing §4's last row (exact):
   - New entry: "**No answer.** The server didn't answer, so we can't tell whether it was posted. Check Posted before you try again."
   - Set opening balance: "**No answer.** The server didn't answer, so we can't tell whether the opening balance was posted. Check Posted before you try again."
   - Correct entry: "**No answer.** The server didn't answer, so we can't tell whether the correction was posted. Check Posted before you try again."
   - In each case the fields stay, the post button comes back, and the Posted list behind the dialog reloads (`invalidate`).
- ux-designer updates `#refused-network` and the spec row (edit 6).

**SC9: accepted.**
- Both routes read with `readCappedBody`, 131072 bytes (128 KiB). The largest valid body is about 110 KB: 50 lines × (500-character memo × 4 bytes + about 150), plus a 500-character description.
- The 500-character limits count code points of the NFC form (`[...t.normalize('NFC')].length`). The text is stored as sent; the stamp normalizes it.
- The log keys are exactly `entity_id`, `kind`, `line_count` (posted) and `entity_id`, `kind` (corrected).

**SC11: accepted.**
- New `tests/layers/poly-211-unmarked-writers.test.ts`: no non-test file under `apps/web/src` imports `postEntry`, `postEntries`, `correctEntry` or `reverseEntry` from `@poly/ledger`. It is shown red with a planted import in a route file.
- A ledger unit test (`packages/ledger/src/manual.test.ts`): each of `postManualEntry`, `postOpeningBalance` and `correctManualEntry` writes its marker.
- Q1 itself stays with the Principal.

**Counts moved by this addendum:**
- `definers.json` 129 → 131 (`check_manual_entry`, `check_manual_line`).
- gate-check `definers` + 2.
- `LEDGER_TRIGGERS` + 2 (`public.journal_entry:journal_entry_45_manual`, `public.journal_line:journal_line_13_manual`).
- The prosrc pin covers both functions and the L0–L4 texts.
- The other numbers of §3 and §4 are unchanged.

**§8 gains (qa; red first with the planted fault named):**
- **SC1:**
  - a `manual` entry; `SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE`; a custodial/3100 pair → the L3 text. The same with a EUR line → the L2 text.
  - an `opening` entry with two lines, fired early, then a third line → the L4 text;
  - the `ALL IMMEDIATE` order case;
  - a rolled-back savepoint → refused at commit.
- **SC2:** the mirror lines, `_30` fired early, then a custodial pair → the L1 text.
- **SC3:**
  - a reversal marked `opening` → the L0 text;
  - three marker mismatches → the S1 text.
- **SC4.1–SC4.11** as listed by seceng, the SC4.8 early-fire case included.
- **SC5:** the column-grant pin.
- **SC6:** every 404 case, compared byte for byte; a seat locked mid-request → 404.
- **SC7:**
  - e2e: a double click and a double Enter each leave one new entry, counted by `journal_number`;
  - the three no-answer texts.
- **SC8:** each body compared whole; a foreign account at line 2 → `{code: 'not_postable', line: 2}`.
- **SC9:** 129 KiB → 413 `too_large`; 500 × U+0958 → 400; the log keys exact.
- **SC10:** the viewer's serialized page data carries no member user id; `?entry=` foreign, unknown or malformed adds nothing.
- **SC11:** the two tests above.
- **SC12:** a step-5 refusal, then a post → number n+1.
- **The cost guard:** the POLY-200 case (b) ratio of SC1.

**Q5 for the lead: a request key per dialog open, so a retry is always safe (seceng's stronger form).**
- What it costs: the key must be stored where the server can find it again.
  - As a journal column: the chain covers every entry column but `created_txid`, so this needs chain encoding version 2.
  - As a new table: row-level security, grants, purge and export coverage.
- What the two parts above leave: a person who ignores "Check Posted" can post twice, visibly, and corrects it with Correct entry.
- **Recommend:** not in this loop. File it on POLY-189.

## Lead's question 1: normal balance and contra accounts (facts from the tree; no ruling change)

Read at `4a0877c1`.

**(a) Where an account's normal balance comes from, and whether the pages get it.**
- It is a column: `ledger_account.normal_side`, NOT NULL, `'debit'` or `'credit'` (`0033_ledger_tables.sql:65, 72`).
- It is not free. The shape guard refuses, for every inserter, a side that does not follow the class: asset and expense debit, everything else credit. The text is `ledger account % normal side does not follow its class` (23514, `0052:80–82`).
- So today it is derived from the class in effect. It is stored, never chosen, and never differs from the class rule:
  - the writers set it from the class (`packages/ledger/src/chart.ts:156`, `custodial.ts:64`);
  - the templates carry it (`0050:25–43`).
- **No DTO carries it.**
  - `ChartRow` (`chart-types.ts:19–`), `PostableAccount`, `EntrySummary` and the ruling's `EntryAccount` carry `class` only.
  - No read in `packages/ledger` or `packages/posting` selects `normal_side`. The only uses are the two INSERTs above.
- A Dr/Cr badge can therefore be drawn from `class` today, or from a new `normalSide` field read from the column; both give the same answer now.

**(b) Contra accounts.**
- **No contra concept exists anywhere.** There is no column, no template row, no Add account option, and no word in PRD, ARCH or DESIGN (searched for "contra" at `4a0877c1`; the only hit, `0050:51`, is "Section 1256 contracts").
- An account such as Accumulated depreciation under Assets, or Draws under Equity, can be added today (POLY-210). It takes its class's side: Accumulated depreciation is `debit`, Draws is `credit`.
- **Nothing refuses a balance on the "wrong" side.** No rule checks the sign of a balance. Such an account simply carries a negative balance for its class (credit on an asset, debit on equity).
- **Where the class-based assumption is used:**
  - **Opening balance sign (ruling §2.1, A4):** by class. An asset is debited and a liability credited. So an opening balance on Accumulated depreciation would debit it, the wrong way. The form offers no other sign, because the amount is above zero.
  - **The per-line sentences (spec § Journal entries by hand):** by class and side. A credit to Accumulated depreciation reads "What you own in Accumulated depreciation goes down by …", which is correct in effect but not in the contra account's own terms. A debit to Draws reads "… part of the owners' stake, goes down", which is correct.
  - **Inactive (L3, `0052:380–391`):** needs a zero balance; it is sign-blind and unaffected.
  - **Reports:** none built. POLY-206's balances and register, and POLY-63's net worth, will sum signed lines, so a contra balance lowers its group's total correctly whatever the badge says. Only the display sign (show a balance positive on its normal side) would depend on `normal_side`.
  - **Posted list:** unsigned sum of debits; no use.

**(c) What a contra flag would cost.**
- **Schema (one migration):**
  - `ledger_account.contra boolean NOT NULL DEFAULT false`. `ADD COLUMN` with a constant default rewrites no row; existing rows read `false`.
  - A `poly_app` INSERT grant on the column, and SELECT.
  - The export picks it up by itself: columns come from the catalog (`export-tables.ts:1–3`). The column changes the export's ledger_account column list; the hash chain covers only entries and lines, so it does not change.
- **Guard:** `ledger_account_shape` is rewritten (`CREATE OR REPLACE`, a guard replacement that seceng reviews against 0052's body).
  - The side rule becomes: the class's side, or its opposite when `contra`.
  - Plus: `contra` only on an account with a parent and no `system_key`, and no custodial account; it does not change after insert (or does, by a ruled path).
  - The audit payload (`0052:511–`) gains it.
- **Add account:** a checkbox in the form ("Contra account: its balance runs against its group"), the request body and DTO, the openapi entry, and design states.
- **Opening balance:** the sign rule becomes "debit on the normal side": by `normal_side`, not class. It is one line in `postOpeningBalance` and one in 0053's O1/L4 (asset or liability → normal side). If this loop signs by `normal_side` now, it equals class today and needs no change later.
- **Picker and postable predicate:** unchanged.
- **Sentences:** a contra variant per class, five new sentences (design).
- **Where it belongs:** neither this loop nor POLY-212 (move and renumber change where an account sits, not how it balances). It is its own issue, sized Standard (one migration, one guard rewrite, Add account and design), placed before POLY-206, whose balances, register and Dr/Cr display read it.
- **Recommendation:** in this loop, sign the opening balance and read the badge from `normal_side` rather than `class`, so nothing here changes when the flag lands. File "Contra accounts" as its own issue ahead of POLY-206. A badge drawn now is correct for every account that exists.

**(d) How a manager can give an asset account a credit balance today.**
- **On `main` today:** through the import review. A manager's line on a postable non-custodial asset may be a credit (POLY-191 Addendum 5 manager lines; POLY-210 made such assets postable), and nothing checks the account's resulting sign. That is the only path.
- **After this loop:** also by New entry, as a credit line on the asset; nothing refuses it.
- **Not by Set opening balance:** it always debits an asset.
- **Not by the custodial sub-accounts' feeds,** whose locked line follows the bank's sign: a checking account can go negative on an overdraft, by the bank's own row.

## Addendum 2: the Principal's screen notes (design @ `73ed66c2`, 46 states)

Where it differs from §0–§11 and Addendum 1, this addendum governs. No route, code or database rule changes.

**1. Texts (exact; sentence case).**
- **The action:**
  - the dialog title, the Transactions button and the GL menu item read **New journal entry** and **New journal entry on this account**;
  - the Posted source line and the popover trail label read **Manual journal entry**;
  - Correct entry's subtitle reads "Manual journal entry · {date} · posted by {actor} · Corrects {journalId}".
  - "Correct entry" keeps its name. "New entry" in §0–§11 means this action wherever it names the screen; the state ids keep their names (`#new`, …).
- **The gloss** gains: "Each account carries its normal balance, Dr or Cr: the side that raises it. What you own and what you spend are Dr; what you owe, what you earn and the owners' stake are Cr."
- **The normal balance is text, never a badge.**
  - **A line's sentence:**
    - with an account chosen: "Normal balance Dr" (or "Cr") alone;
    - with an amount too: "Normal balance Dr · " followed by the class sentence, for example "Normal balance Dr · What you own in Sailboat goes up by $500.00." or "Normal balance Cr · What you owe on Car loan goes down by $407.50."
    - "Dr" or "Cr" is an `abbr` titled "debit: a debit raises it" or "credit: a credit raises it".
  - **A picker option** shows plain "Dr" or "Cr" in its tag column, titled "Normal balance: debit" or "Normal balance: credit".
  - Set opening balance's subtitle and Correct opening balance's fixed account carry no normal balance.
- **The live opening line:**
  - asset: "Normal balance Dr · What you own in {name} starts at {amount}.";
  - liability: "Normal balance Cr · What you owe on {name} starts at {amount}.";
  - with the amount empty or invalid, "Normal balance Dr" (or "Cr") alone.
  - Dr or Cr comes from `normalSide` (point 2); "What you own in" or "What you owe on" comes from `class`.
- **§4 is unchanged:** none of its texts names the action. The §4 header "Page text (New entry and Correct entry)" reads "(New journal entry and Correct entry)".
- **Still to apply (ux-designer):** Addendum 1's SC7 no-answer texts. At `73ed66c2`, the spec's "No answer" row and `#refused-network` still read "…so nothing was saved. Try again." That is the false claim SC7 removes. The Addendum 1 texts govern and tests take them from there.

**2. The normal balance reads the stored column, not the class.**
- **DTOs:**
  - `EntryAccount.normalSide: 'debit' | 'credit'`;
  - `ChartRow.normalSide` (Set opening balance's live line, opened from the chart);
  - `normalSide` on every line of `manualEntries` (ledger) and `ManualRow` (posting): `lines` and each trail entry's lines. Correct entry and Correct opening balance pre-fill from these.
  - Each is selected from `ledger_account.normal_side`, never computed from `class`.
- **Opening sign:** `postOpeningBalance` and `correctManualEntry` (kind `opening`) debit the account when its `normal_side` is `debit` and credit it when it is `credit`; 3100 takes the other side. This replaces §2.1's "asset … liability" rule; the result is the same for every account that can exist today (shape guard `0052:80`).
- **0053 does not check the opening's side.** O1/L4 still check the shape: two lines, one on 3100, one on an asset or liability account on the hand predicate.
- **Tests (qa):**
  1. For one fixture chart, every `entryAccounts`, `ChartRow` and manual-line `normalSide` equals the column, read raw as superuser.
  2. **Shown red by the field, not the class:** in the serial group, with `ledger_account_30_shape` disabled inside the test's transaction (superuser, rolled back after, as pins-review F7), insert an asset account whose `normal_side` is `credit`. Then:
     - `postOpeningBalance` on it credits it;
     - `entryAccounts` reports `credit`.
     - Red if either reads `class`.
  3. **e2e:**
     - A line on an asset reads "Normal balance Dr · …" and a line on a liability "Normal balance Cr · …".
     - The picker options read Dr and Cr.
     - The live opening line reads "Normal balance Dr · What you own in {name} starts at {amount}."

**3. Inactive accounts** (`#correct-inactive`, `#popover-inactive`; `#picker-inactive` already reads `takes`). No Inactive badge anywhere in this dialog's flow.
- **Read:** `inactive: boolean` on every line of `manualEntries` and `ManualRow` (`lines` and trail lines), set from `ledger_account.inactive_at IS NOT NULL` at read time. The same read carries `normalSide`.
- **`#correct-inactive`:**
  - the line keeps the account (number and name only) and is marked invalid with "Inactive: it takes no new entries. Choose another account." in place of its sentence;
  - Post correction is disabled with "Choose another account for line {line} to post.";
  - the server's `inactive_account` (§4) is the backstop.
- **`#popover-inactive`:** the leg's leaf is followed by "(inactive)" in muted 12px (`.leg-inactive`), titled "Takes no new entries and is left out of the account lists. It stays in reports, its register and exports."
- **Correct opening balance on an inactive account:** the account is fixed, so the dialog shows the §4 `inactive_account` text, Close only, with Post correction disabled. That is the drawn opening variant of the rule; no new state.

**§5 map, the new states:**

| State | Source |
|---|---|
| `#opening-popover` | `ManualRow` with `source: 'opening'` |
| `#opening-correct` | the same row's lines with `normalSide` (the fixed account); POST `…/correct` `{kind: 'opening'}` |
| `#opening-corrected` | its 201 |
| `#correct-inactive` | `ManualRow` line `inactive: true` |
| `#popover-inactive` | `ManualRow` line `inactive: true` |

The rest of §5 stands; there are 46 states at `73ed66c2`, and no state is removed.

**Seam (qa):**
- `EntryAccount` gains `normalSide`.
- `TrailLine` (both the ledger and posting shapes) gains `normalSide` and `inactive`.
- `ChartRow.normalSide`.
- The two tests of point 2 and an `inactive` row: a leg on an account made inactive after posting reads `inactive: true`, and a viewer's row carries it too.

**Backend's two points (backend-211, ruled):**
1. **Yes, as built.** A7 changes the existing `correctEntry`'s reversal text; §2.1 says the hand route shares it. No test pins the old text (grep "Reversal of" at `d8747ede`: only `index.ts:188` and qa's `REVERSAL_TEXT`), and no imported correction exists (`correctEntry` has no caller outside tests).
2. **Yes, as built.** A memo is null or 1 to 500 characters (A9); `""` is refused (400 `invalid`), and the route does not coerce it. The page sends `memo: null` for an empty or whitespace-only memo field, and never `""`.

## Addendum 3: the log keys (backend-211's gap)

`packages/config/log.schema.json` has `additionalProperties: false`, and its `kind` is an enum of mail kinds, so §4's `kind` and `line_count` would be dropped. This addendum replaces §4's and SC9's key lists; nothing else changes.

- **New key `entry_kind`**, not `kind`: `{type: 'string', enum: ['entry', 'opening']}`. Reusing `kind` would mix hand entries with mail kinds in one log search.
- **New key `line_count`**: `{type: 'integer', minimum: 2, maximum: 50}`. An opening balance logs 2.
- **Lines:**
  - `journal.manual_posted` carries exactly `entity_id`, `entry_kind`, `line_count`;
  - `journal.manual_corrected` carries exactly `entity_id`, `entry_kind`.
  - Both event names already fit the `event` pattern.
- **Pins:** in `packages/config/src/log.test.ts` (qa):
  - the allowed-fields list gains `'entry_kind', 'line_count'` under a `// POLY-211` comment;
  - the two shapes are pinned with `toEqual` as above;
  - the existing forbidden-name filter (payee, memo, amount, account, name, description, journal, …) stays and passes, since neither key matches it.
  - backend-211 edits the schema.
- **SC9** holds with these key sets, and its log test asserts them exactly. The audit position of seceng's §4 holds unchanged: the entry is its own audit record, no `audit_event` row is written, and no audit list changes.
- **SECURITY:** only the §9 "Logged" list (l.1715) and C-33's declared-fields sentence gain the two keys and the two event names. That is seceng's text after green.

**SC6 seam: the 42501 mapping lives in the ledger writer, not the route.**
- **Where:** `packages/ledger/src/manual.ts`, `policyRefusal(tx, entityId, err): Promise<never>`, called by `postManualEntry`, `postOpeningBalance` and `correctManualEntry`.
- **How:**
  - Steps 3–6 run inside a savepoint (a nested `tx.transaction`) on the caller's `tx`.
  - On an error whose SQLSTATE is `42501` (keyed on the code, never the text), the writer rolls back to the savepoint and runs step 2's role read again on the same `tx`. Under READ COMMITTED that read sees a lock committed meanwhile.
  - No visible entity → `LedgerRefused`. A member below manager → `LedgerForbidden`. Still a manager → the original error is rethrown, which answers 500.
- **The route** maps `LedgerRefused` and `LedgerForbidden` as it maps every other ledger error; it holds no SQLSTATE logic.
- **Tests:**
  - The unit test calls `policyRefusal` with a stub `tx` and a 42501 error whose text varies.
  - qa's two tx-wrapper tests at `97aefeda` stand as written.
