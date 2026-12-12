# POLY-211 pins review: qa's seam (architect)

Against the seam at `6d889bb9` (`tests/db/helpers/manual.ts`, `tests/db/helpers/web-api.ts`) and the ruling at `fe853229` (§2–§4 and Addendum 1). **Nine findings: F1–F9.** F4–F7 must change before the reds; the rest are small.

## 1. Does the seam match the ruling?

**Matches, character for character:**
- every 0053 text in `T` (S1, R1, D1, C1, M1, O1, O2, L0, L1);
- `REVERSAL_TEXT`, `OPENING_TEXT` and `MANUAL_MAX_LINES`;
- the type shapes: `ManualLine`, `EntryAccount` (five classes, five `takes`), `PostedBy`, `TrailEntry` (the posting shape, with `postedBy`), `ManualRow` (13 keys, as §2.3), `PostBody` and `CorrectBody`;
- `MANUAL_FUNCTIONS`, `MANUAL_TRIGGERS`, and the two route paths;
- `PROSRC_FRAGMENTS`: it covers every text of both functions (L2, L3 and L4 reuse C1, M1 and O1).

**Gaps:**
- **F1.** `R` has no body for the four answers that carry more than `{code}`, and no 201 shapes. Add builders and compare each body whole (SC8):
  - `R.inactive(line)` → 422 `{code: 'inactive_account', line}`;
  - `R.notPostable(line)` → 422 `{code: 'not_postable', line}`;
  - `R.openingExists(journalNumber)` → 409 `{code: 'opening_exists', journalNumber}`;
  - `R.alreadyCorrected(by, at)` → 409 `{code: 'already_corrected', by, at}`, and `R.alreadyCorrectedBare` → 409 `{code: 'already_corrected'}`;
  - `POSTED_201` `{entryId, journalNumber}`;
  - `CORRECTED_201` `{reversal: {entryId, journalNumber}, replacement: {entryId, journalNumber}}`.
- **F2.** The ledger's own `ManualEntry` and its trail are not typed. They carry `actorId`, not `postedBy` (§2.2); only posting turns `actorId` into `postedBy`. Add `LedgerManualEntry` and `LedgerTrailEntry` with `actorId`, so a ledger test cannot pass on the posting shape. SC10 then holds that `actorId` never reaches a viewer's page data.
- **F8.** The header comment says "each raise is 23514", but `T.CHAINED` is 42501 (`0042:450`). Assert 42501 for it.

## 2. Assertions that would pass a wrong build

- **F3.** `utcToday` reads the clock on its own connection, not in the transaction that commits. SC4.5 asks for both dates from the database clock in the same transaction. Read `(statement_timestamp() AT TIME ZONE 'UTC')::date` through `q` inside the `asUser` block, or the D1 rows flake across UTC midnight.
- **F4.** `handAccounts` lacks accounts whose absence lets a wrong predicate pass:
  - **Suspense** (`takes: 'yes'`; a build that drops it from the hand predicate passes every row);
  - **an account under 1200** (`fixed_income`): the fixture has only 1300, so a build that tests only `marketable` passes;
  - **7990** (legacy), **a nature parent** (1100 `cash`, system-keyed) and **an untagged category**: the SC4.2 list names them;
  - a **custodial card liability**, so `takes: 'custodial'` is tested beyond one asset.
  - Each gets its expected `takes` in one `entryAccounts` table row, plus the parity row (`yes` set = `postableAccounts` less `securities` = where a `manual` line commits).
- **F5.** **The unmarked bank-balance fixtures do hide three wrong builds.** qa is right that 0053 does not govern them and that none needs to change. But those fixtures sit on custodial accounts, and a product opening can never target one. So no row puts an unmarked 3100 entry beside a product opening on the same account. A build that keys on "has a line on 3100" or "has no draft" instead of the marker then passes. Add three rows:
  1. On `handAccounts.asset`: an unmarked entry (asset debit, 3100 credit), then `opened()` on the same account → 201. Red if O2 or the `opening` read counts 3100 lines.
  2. With the existing bank fixtures present: `manualEntryCount` is the number of marked entries only, and no fixture entry appears as a `ManualRow`. Red if the read takes entries with no draft.
  3. `chartTree` `opening` is null and `canOpen` is true on the account of row 1.
- **F9.** `posted()` and `opened()` return any 201 body. Compare them with `toEqual` against the F1 shapes, with `expect.any(String)` for the ids, so an extra or renamed key fails.

## 3. Isolating the two database guards

Four pairs share a text between the line trigger `_13` (fires at INSERT) and a commit-time check: M1/L3, C1/L2, L1 with `_30`, and L0 (both `_13` and `_45`). If the line row asserts only the text, removing `_13` still passes, because `_45` or `_30` raises the same text at COMMIT.

- **F6. Assert the stage.** `asUser` rejects inside `fn` for a statement refusal and after `fn` for a commit refusal. Add `refusedAt(stage: 'insert' | 'commit', …)`, which catches the line insert itself inside `fn`.
  - Every `_13` row asserts `'insert'`.
  - Every `_45`-only rule (S1, R1, D1, O2) asserts `'commit'`.
- **F7. The `_45` backstops are unreachable while `_13` stands.** M1, C1, O1 and the entry-level L0 are all caught first at INSERT, or by `_20_lines` when there are fewer than two lines (it sorts before `_45`). They need rows with `_13` out of the way, in the serial group: a superuser `ALTER TABLE public.journal_line DISABLE TRIGGER journal_line_13_manual` inside the test's transaction, rolled back after. Then, as `poly_app`:

| Row | With `_13` disabled | Expect at commit | Red if |
|---|---|---|---|
| B1 | `manual`, a balanced pair on a custodial account and 3100 | M1 text | `_45` lacks M1 |
| B2 | `manual`, a EUR line on a USD account | C1 text | `_45` lacks C1 |
| B3 | `opening`, three balanced lines (3100 and two assets) | O1 text | `_45` lacks O1 |
| B4 | a reversal marked `manual`, with its mirror lines | L0 text | `_45` lacks the entry-level L0 |

If DDL in the serial group is not wanted, these four go to qa's mutation check instead, each shown red by dropping the `_45` branch. Either way they are named.

**The other direction (a `_13` fault hidden by `_45`) is closed by F6:**
- L3 and L2 assert `'insert'`;
- L4: a third line on an opening fired early;
- L1: the SC2 early-fire row (`_30` fired first, so only `_13` can refuse);
- L0: a marked reversal's first line asserts `'insert'`.

**Rules with one owner, no overlap:**
- `_45` only: S1, R1, D1, O2;
- `_13` only: L4's "third line" and "repeated side", which need the early fire (SC1 rows).

## 4. Smaller notes

- `web-api.ts` also re-spaces the existing invitations line (`route('/api/v1/invitations/[id]',() =>…`). Harmless; restore the spacing if the lint asks.
- `handAccounts` inserts as superuser with numbers like `1450`, which are not product-shaped (a child of 1000 is `1000-001`). The shape guard's signed-in rules do not apply to a superuser, so this is fine for the database rows. For any row that reads the chart's order, use product-shaped numbers.
