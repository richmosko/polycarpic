# POLY-206 test seam (backend-lead)

The surface qa writes the reds against. Bodies throw (`POLY-206 seam: … not built`) except `chartTree`, which keeps working and sends
placeholders (`balance`/`total` `"0.00"`, `period` = `{asOf, asOf}`, `equity` zeros) so the current chart tests and e2e stay green.
Binding: the lead's plan (POLY-206.md, two comments) and seceng's G1–G13 (`seceng-206-read.md`).

## Functions (`@poly/ledger`, module `packages/ledger/src/gl-reads.ts`)

| Export | Signature | Refusals |
|---|---|---|
| `chartTree` (exists) | `(tx, entityId, asOf = UTC today) → ChartTree` | `LedgerRefused` (as today) |
| `accountRegister` | `(tx, entityId, accountId, q: RegisterQuery, asOf = UTC today) → AccountRegister` | `LedgerRefused`; `LedgerInputError('invalid')` |
| `journalEntries` | `(tx, entityId, q: JournalQuery) → JournalList` | `LedgerRefused`; `LedgerInputError('invalid')` |
| `ledgerEntry` | `(tx, entityId, entryId) → LedgerEntry` | `LedgerRefused` |
| `CATEGORY_PERIOD` | `'month' \| 'year'`, set to `'year'` (the Principal, Q-P2) | one line |
| `LEDGER_PAGE_SIZES` `[25, 50, 100]`, `LEDGER_MAX_PAGE` `100000`, `JOURNAL_SORTS` | constants | |

`chartBalances(tx, entityId, asOf)` is package-internal (reached through `chartTree`; not in the export list). The export list in
`packages/ledger/src/index.test.ts` is updated.

Order inside every read: `has_role(entity,'viewer')` first (G1) → `LedgerRefused`; then the account/entry looked up inside the entity
(unknown, foreign, other entity's → `LedgerRefused`); then each query value checked → `LedgerInputError('invalid')`. So a 400 never confirms an entity.

## Query values (strings as received; `null`/absent takes the default)

- Register: `page` integer 1…100000 (default 1); `size` one of 25, 50, 100 (default 25).
- Journal list: `from`, `to` ISO dates, `from ≤ to` (default: the month of UTC today, 1st to today); `sort` one of
  `date_desc` (default), `date_asc`, `amount_desc`, `amount_asc`, `jid_desc`, `jid_asc`, ties by journal number in the sort's direction;
  `page`, `size` as the register; `focus`: a UUID of an entry of this entity dated in the range → the page holding it, `page` ignored;
  anything else (malformed, unknown, another entity's, out of range) → ignored, the answer equals the no-focus answer (G3).
- An empty string is a bad value (400), not absent.

## Types (`@poly/ledger/chart`, file `packages/ledger/src/chart-types.ts`; also re-exported from `@poly/ledger`)

- `ChartRow` + `balance`, `total` (two decimals, signed, on the row's own `normalSide`; `total` = own + descendants by `parentId`).
- `ChartTree` + `asOf`, `period {from, to}`, `equity {retainedEarnings, netIncome}` (credit-positive: a profit is positive).
- `AccountRegister { account{id, number, name, path, class, normalSide, contra, inactive, custodial}, asOf, balance, rows: RegisterRow[], page, size, total }`.
- `RegisterRow { entryId, journalNumber, postingDate, description, status, debit, credit, balance, lastOfYear, link }` — one row per entry (Q-A2); no who-posted (G4).
- `JournalList { rows: JournalRow[], from, to, sort, page, size, total, allTotal }`;
  `JournalRow { entryId, journalNumber, postingDate, description, postedBy, status, amount, reverses, reversedBy, corrects[] }`.
- `LedgerEntry { entryId, journalNumber, postingDate, description, postedBy, postedAt, status, source, amount, lines: EntryLeg[], trail: LedgerTrailEntry[], reverses, reversedBy, canCorrect }`.
- `EntryLeg { accountId, number, path, side, amount, memo, taxTag, class, normalSide, contra, custodial: boolean }` — every leg, custodial included (Q-S1).
- `LedgerPostedBy` = `{kind:'member', name}` | `{kind:'former'}` | `{kind:'manager'}` (D54; a viewer always gets `manager`).
- `LedgerEntryStatus` = `posted` | `corrected` | `reversed` | `reversal`.

## Semantics the reds can pin

- Money: every figure is text at exactly two decimals, signed where it can be negative (`-12.34`), never `-0.00`; `debit`, `credit` and `amount` are unsigned.
- `asOf` is a positional optional argument: `chartTree(tx, e, asOf?)`, `accountRegister(tx, e, accountId, { page, size }, asOf?)`.

- `asOf` = UTC today by default. A line counts when `posting_date ≤ asOf`.
- Income/expense rows, and their class totals, count `period` = [1 Jan of asOf's year, asOf] (CATEGORY_PERIOD `year`); so Income total − Expenses total = `equity.netIncome`. Balance-sheet rows count everything ≤ asOf.
- RE = income − expense dated before 1 Jan of asOf's year; NI = income − expense dated 1 Jan … asOf (credit-positive).
- Register (Q-A1, the lead's case): an original and its reversal are left out together **only when both are dated ≤ asOf** — and, on an
  income or expense account, **in the same calendar year**. Otherwise each one dated ≤ asOf is a row: the original `reversed` when its
  reversal is dated ≤ asOf (a pair crossing 1 January), else `posted`/`corrected`; the reversal `reversal`. A reversal dated after asOf has not
  happened. Hence the first row's `balance` (newest) = `AccountRegister.balance` = the chart's `balance` for that account at the same asOf, always.
- Income and expense accounts: every year's rows are listed, and the running `balance` restarts at zero on each 1 January, so the header and
  the newest figure equal the chart's year-to-date figure. Balance-sheet accounts run from the first line.
- `RegisterRow.lastOfYear` (the lead's plan, fourth part §3): on an income or expense account, true on the newest row of each calendar year
  before asOf's year (by posting date, then journal number), whatever page it lands on; the screen draws the year's "ended at" line above it.
  False on every other row and on every row of any other class.
- `RegisterRow.link` (the lead, 2026-12-16): `{ journalNumber, postingDate }` of the reversal on a `reversed` row, of the original on a
  `reversal` row (whatever its date, even after asOf); null on `posted` and `corrected` rows.
- `JournalList.allTotal` (the lead, 2026-12-16): every entry of the entity, any date, **future-dated entries included** (it has no asOf), counted
  under the same entity filter as the list (G3); its cost joins qa's measurement. Seam: `link` null and `allTotal` 0 until the build.
  Each row's `balance` is the account's balance after that row on its own normal side. `debit`/`credit` are unsigned sums of that entry's lines on the account.
- Journal list: every entry dated in range is a row, reversals included; `amount` = sum of debits; `status` is read with no asOf (a reversal on any date counts).
- `ledgerEntry.canCorrect`: manager and the entry is live (not a reversal, not reversed); false for a viewer (G5).
- Trail `taxTag` on Transactions (C13): `ManualEntryLine` gains `taxTag: string | null` in the build (Transactions' trail legs, viewer included);
  not in the seam because the field is filled by the same change.

## Routes

| Method, path | Body schema (`apps/web/src/lib/api/schemas.ts`, strict) | Codes |
|---|---|---|
| GET `/api/v1/entities/{id}/chart` (exists) | `chartTree` + new keys | 200, 401, 403 gated, 404 `not_found`, 429 `too_many` |
| GET `/api/v1/entities/{id}/accounts/{accountId}/register?page&size` | `accountRegister` | 200, 400 `invalid`, 401, 403 gated, 404, 429 |
| GET `/api/v1/entities/{id}/journal-entries?from&to&sort&page&size&focus` | `journalList` | 200, 400 `invalid`, 401, 403 gated, 404, 429 |
| GET `/api/v1/entities/{id}/journal-entries/{entryId}` | `ledgerEntry` | 200, 401, 403 gated, 404, 429 |

- Order in each route: `limit('ledger_read')` (120 per account, 360 per address a minute; G10) → ids (malformed → 404) → read →
  `answerLedgerRead` (`apps/web/src/lib/server/ledger-read.ts`: `LedgerRefused` → 404 `{"code":"not_found"}`, `invalid` → 400) → strict parse → reply.
- A 403 is only the second-step gate, never a role answer on these reads (viewer+ get 200).
- Success logs nothing (G11).
- Registered in `apps/web/src/lib/api/registry.ts`; `openapi.json` regenerated; the contract list in `openapi-contract.test.ts` updated.

## Page route (frontend's, named here for the 404 matrix)

`/general-ledger/accounts/[accountId]`: its load calls `accountRegister` as the caller; every refusal above is the same 404 page, and it never
switches the shell's entity.
