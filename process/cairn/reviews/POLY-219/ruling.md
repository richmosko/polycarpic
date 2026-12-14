# POLY-219 ruling: correct imported entries (architect)

Rules to: the Principal's decisions on POLY-219.md @ `8c9d5a8f` (X5 stronger form; Q1–Q5, D1–D3, D12 as drawn), seceng's preconditions @ `d29950cd` (X1–X7, M1–M5, X5a–X5c, T1–T15), the screen @ `585a1725` (`docs/DESIGN/styled-screens/correct-imported.html`), and the inventory @ `8fc64097`. Tree read at `8c9d5a8f`. Numbers marked (unmeasured) gate nothing.

## 1. What is built

A manager corrects a live `import` entry E. In one transaction, the ledger writes a reversal V of E and a replacement R marked `import`, with `replaces_entry_id = E` and dated as E. When R is inserted, the database itself moves every draft of E to R. R's bank lines are copied from E on the server. Only R's manager lines and description come from the request. The raw rows stay `posted` and are never offered for review again.

## 2. Database: migration `0056_correct_imported.sql` (one file)

**2.1 Grant and policy (X5b).** Runs as `poly_owner`: `GRANT UPDATE (entry_id) ON public.draft TO poly_journal;` and `CREATE POLICY draft_journal_update ON public.draft FOR UPDATE TO poly_journal USING (true) WITH CHECK (true);`. Nothing else is granted.

**2.2 `app.repoint_import_drafts()` (X5, X5a; M1).**
- A `poly_journal` `SECURITY DEFINER` function with `SET search_path = ''`.
- Trigger `journal_entry_41_import_repoint`: `AFTER INSERT ON public.journal_entry FOR EACH ROW WHEN (NEW.source_ref = 'import' AND NEW.replaces_entry_id IS NOT NULL)`. It fires immediately (not deferred) and is `ENABLE ALWAYS`.
- Body, in this order:
  1. E's `source_ref` must be `'import'`; otherwise 23514 `journal entry % does not keep the source of the entry it replaces` (S1's text).
  2. A row with `reverses_entry_id = E` must exist with `created_txid = pg_current_xact_id()`; otherwise 23514 `journal entry % replaces an entry that is not reversed in this transaction`.
  3. `UPDATE public.draft SET entry_id = NEW.id WHERE entity_id = NEW.entity_id AND entry_id = NEW.replaces_entry_id`.
  4. `GET DIAGNOSTICS` must show at least 1 row; otherwise 23514 `journal entry % replaces an entry that links no draft`.
- **M1 is held here, not in `check_manual_entry`.** Step 2 is R1 for `import`, made stronger by X3 (same transaction). It runs immediately on every import replacement, replica mode included. `check_manual_entry` (`0055:562–688`) is **not** replaced, so S1 (`0055:583–586`) stays byte-for-byte (M2). This is a different form from AC 9's "R1 widened", with the same behaviour; seceng to confirm in conditions.

**2.3 `app.refuse_posted_draft()` replaced (X1–X3, X5c, X6).** It stays invoker, `poly_owner`'s, under trigger `draft_90_frozen`. The body is 0040's with one inner branch added before the raise:
```
IF OLD.entry_id IS NOT NULL THEN
  IF TG_OP = 'UPDATE' AND current_user = 'poly_journal' AND NEW.entry_id IS NOT NULL THEN
    IF (pg_catalog.to_jsonb(NEW) - 'entry_id') = (pg_catalog.to_jsonb(OLD) - 'entry_id')
       AND EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = OLD.entity_id AND r.id = NEW.entry_id AND r.replaces_entry_id = OLD.entry_id
                     AND r.source_ref = 'import' AND r.reverses_entry_id IS NULL AND r.created_txid = pg_catalog.pg_current_xact_id())
       AND EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.entity_id = OLD.entity_id AND v.reverses_entry_id = OLD.entry_id
                     AND v.created_txid = pg_catalog.pg_current_xact_id()) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'a posted draft is frozen' USING ERRCODE = '42501';
END IF;
```
- The role test sits in the outer IF, so the reads of `created_txid` run only as `poly_journal`.
- `draft_10_stamp` returns NEW unchanged on a posted draft (`0040:80–82`), so the jsonb equality holds on a genuine move.
- DELETE and NULL as NEW stay refused for every role.
- `refuse_posted_draft_line` is unchanged (X6).

**2.4 `app.check_draft_entry_live()` (X4).**
- A `poly_journal` definer with two `DEFERRABLE INITIALLY DEFERRED` constraint triggers, both `ENABLE ALWAYS`:
  - (a) `journal_entry_49_reversed_drafts`: `AFTER INSERT ON public.journal_entry`, `WHEN (NEW.reverses_entry_id IS NOT NULL)`. It checks the reversed entry.
  - (b) `draft_49_entry_live`: `AFTER UPDATE OF entry_id ON public.draft`. It checks OLD's entry and the draft's current entry, re-read.
- For each checked entry X: if X has a reversal and any draft of the same entity still has `entry_id = X`, it raises 23514 `journal entry % is reversed but draft % still links it`.
- It is scoped to the touched entry only; there is no ledger scan.
- **The per-row guard (T2).** Every event that can break the invariant (a reversal's insert, a draft's move) queues its own check, so no early pass can be invalidated without a re-check. Under `SET CONSTRAINTS ALL IMMEDIATE`, (a) fires before the drafts move and refuses. That fails closed, and T2 asserts the refusal. A reverse-only of an import entry is refused (T10).

**2.5 Postconditions in the migration.** As `postgres`, which reads everything (memory: the owner reads nothing under FORCE RLS):
- `pg_trigger` holds the three new triggers with `tgenabled = 'A'`.
- `has_column_privilege('poly_journal', 'public.draft', 'entry_id', 'UPDATE')` is true and `has_column_privilege('poly_app', …)` is unchanged.
- No row is read or written.

**2.6 Counts against the tree.**

| Count | Now | After |
|---|---|---|
| Migration files (0000–0055) | 56 | 57 |
| `poly_journal` `SECURITY DEFINER` functions | 25 | 27 |
| Of those, any that UPDATEs `public.draft` | 0 | 1 (`repoint_import_drafts`) |
| `LEDGER_TRIGGERS` in `infra/backup/restore-lib.sh` (= `tgenabled = 'A'` in public/app) | 135 | 138 |
| `ERROR_CODES` (`apps/web/src/lib/api/schemas.ts`) | 54 | 56 (`bank_account_closed`, `import_check`) |
| Registry operations (`method:` in `registry.ts`) | 41 | 41 (same route) |

The 25 definers were counted statically over the migrations (`SET ROLE poly_journal` + `SECURITY DEFINER`); none runs dynamic SQL. They are: apply_chart_template, bump_write_seq, chain_entry, check_entry_balanced, check_import_entry, check_import_feed, check_import_opening, check_manual_entry, check_manual_line, check_reversal_mirror, create_journal_counter, create_write_seq, draft_link_own_entry, drop_posted_lines, end_connection_feeds, flip_raw_posted, journal_entry_stamp, journal_line_chain_guard, journal_line_open_entry, journal_line_postable, ledger_account_lifecycle, map_provider_account, move_feed_start, remove_ledger_account, seed_chart. T15 pins this list from `pg_proc` (prosecdef, proowner = poly_journal) and greps each `prosrc` for `UPDATE public.draft`.

## 3. Ledger: `correctImportEntry` (new module `packages/ledger/src/import-correct.ts`)

`correctImportEntry(tx, entityId, entryId, body: { kind: 'import'; description: string; lines: ManualLine[] })` returns `ManualCorrected`. The steps run in this order:
1. **Shape.**
   - `lines` has 1 to `MANUAL_MAX_LINES` (50) lines; otherwise `too_few_lines` / `too_many_lines`.
   - Each line is a `side` plus `cents(amount)`; `memo` passes `checkField(…, false)` when not null.
   - `description` passes `checkField(…, true)` (M4).
   - The body carries nothing else; a bank field in it is never read (M5).
2. **Role.** The `checkCaller` reads without the date term: a non-member is `LedgerRefused`, a viewer is `LedgerForbidden`. A malformed `entryId` is `LedgerRefused`.
3. **The original.** It is read as the caller, under RLS: date, number, `source_ref`, `reverses_entry_id`, and whether it is reversed.
   - Missing: `LedgerRefused`.
   - A reversal, or not `import`: `not_correctable`.
   - Reversed: `already_corrected`.
4. **E's lines**, in `line_no` order, each with its account's `custodial_account_id` and `inactive_at`.
   - No line with `custodial_account_id IS NULL`: `not_correctable` (D5: a transfer).
   - Any bank line on an inactive account: `bank_account_closed` (Q1).
5. **Balance.** The request lines' signed sum must equal the negated sum of E's bank lines (native); otherwise `unbalanced`.
6. **Savepoint** (`atSavepoint`, so a 42501 re-reads the role):
   - `writeReversal(E)`. A 23505 on `journal_entry_reverses_entry_id_key` gives `already_corrected`.
   - `insertEntry({postingDate: E's, description, sourceRef: 'import'}, {replaces: E})`. The drafts move here.
   - Then the manager-line accounts are read under the counter lock against the P1 predicate (`check_import_entry` `0052:249–259`, `postableAccounts`): inactive gives `inactive_account {line}`; off P1 gives `not_postable {line}`. `line` is the 1-based index into the request's `lines`.
   - Then `insertLines`: first E's bank lines, copied (account, currency, native, base, fx_rate, memo) in E's order; then the manager lines, built as posting's `post()` builds them (`write.ts`: currency `'USD'`, base = native, memo when not null).
7. **No date check.** G3 holds R to the raw rows' date, and the step-2 future test does not apply.

`errors.ts`: `LedgerInputCode` gains `'bank_account_closed'`. `index.ts` exports `correctImportEntry`. `correctEntry` (`index.ts:89`) is untouched; X4 now refuses its reverse-only of an import entry.

## 4. Route and refusals

The same route, `POST /api/v1/entities/{id}/journal-entries/{entryId}/correct`:
- `journalCorrectBody` gains `z.strictObject({ kind: z.literal('import'), description: handText, lines: z.array(handLine).min(1).max(MANUAL_MAX_LINES) })`.
- The route dispatches `kind: 'import'` to `correctImportEntry`.
- It logs `journal.manual_corrected` with `entry_kind: 'import'` and nothing else (H2).
- On a thrown error, for `kind: 'import'` only and before `answerJournalRefusal`: if `journalRefusalGate(e)` returns gate G1–G5, the answer is `refuse(409, 'import_check')`.
- `answerJournalRefusal` gains `case 'bank_account_closed': return refuse(409, 'bank_account_closed')`.
- The registry's 409 and 422 descriptions name the new codes; `openapi.json` is regenerated.

**D7: every answer of the import correction, with its drawn state:**

| HTTP | Body | When | State |
|---|---|---|---|
| 201 | `{reversal, replacement}` (`entryId`, `journalNumber` each) | done | `#correct-posting` → `#corrected` / `#quick-done` |
| 400 | `{code: 'invalid'}` | shape (bad text, amount, line count, unknown field) | the existing generic error (unreachable from the page) |
| 403 | `{code: 'forbidden'}` | viewer, or role lowered mid-request | `#refused-role` |
| 404 | `{code: 'not_found'}` | non-member, locked seat, unknown, foreign or malformed id | the existing not-found answer |
| 409 | `{code: 'already_corrected', by?, at?}` | E reversed (a correction got there first) | `#refused-corrected` |
| 409 | `{code: 'bank_account_closed'}` | a bank line's account is inactive | `#refused-closed` |
| 409 | `{code: 'import_check'}` | a commit-time import check refused R (a race only, unmeasured) | **new state**, fields live |
| 422 | `{code: 'inactive_account' \| 'not_postable', line}` | a manager line's account, read under the lock | `#refused-check`, with that line marked |
| 422 | `{code: 'unbalanced'}` | the split does not match the bank amount | `#split-off` (the page blocks it first) |
| 422 | `{code: 'not_correctable'}` | E is a reversal, not `import`, or a transfer | none: the page never offers it |
| 429 | `{code: 'too_many'}` | rate limit `entry` | the existing state |
| — | no answer | network | `#refused-network` |

`#refused-reversed` drops: an imported entry is reversed only by a correction (X4), so a reversed original answers `already_corrected`. "Stale" is `#refused-corrected`, as drawn: E cannot change except by a correction.

## 5. Reads for Posted (`packages/posting/src/list.ts` `postedRows`; `checks.ts` `PostedRow`)

`PostedRow` gains these fields, all read through `@poly/ledger` (the journal-SQL lint):
- `entryId`: the live entry (`d.entry_id`).
- `corrected`: `trail.length > 0`.
- `trail: ManualTrailEntry[]`. The chain walk at `manual-reads.ts:175` is moved into an exported `entryTrails(tx, entityId, liveIds)` that `manualEntries` and `postedRows` both call. A viewer's `postedBy` is `{kind: 'manager'}` with no actor id (Q5, H5).
- `bankLines: {path, side, amount, memo}[]`: E's locked lines, read from the entry by a new ledger read `bankLinesOf`, never assembled from sibling rows. `POSTED_LIMIT` can cut a group in SQL; `cutAtLimit` keeps only rows already loaded.
- `correctable: 'yes' | 'transfer' | 'closed'`: `transfer` when `lines` is empty; `closed` when a bank line's account is inactive.

`postedBy` on an imported row stays the live entry's actor, which after a correction is the person who corrected it; the trail carries the original poster.

## 6. Every drawn state → route and data

| State(s) | Data | Route |
|---|---|---|
| `#posted`, pencil cell | `PostedRow.lines.length === 1 && bankLines.length === 1 && correctable === 'yes' && canPost` | `GET` page load (`reviewList`) |
| `#popover`, `#correct-grouped` | `entryId`, `journalNumber`, `bankLines`, `lines`, `source` | page load |
| `#popover-transfer` | `correctable === 'transfer'` | page load |
| `#popover-closed` | `correctable === 'closed'`; the cell is text | page load |
| `#viewer`, `#viewer-popover`, `#viewer-corrected-popover` | `canPost === false`; trail with `{kind:'manager'}` | page load |
| `#quick-picker` | `ReviewList.accounts` (P1, manager only) | page load |
| `#quick-confirm`, `#quick-done` (D1) | body `{kind:'import', description: row.description, lines: [{accountId: new, side, amount, memo}]}` from the row's one line | correct route |
| `#correct`, `#correct-about`, `#correct-why`, `#correct-category`, `#correct-text` | row fields; Description pre-filled (Q2); date shown from `postedDate`, not sent | — / correct route |
| `#correct-inactive` | a line whose `accountId` is not in `accounts` | page load |
| `#split`, `#split-off`, `#split-picker`, `#split-posting` | `accounts`; the balance target is the negated `bankLines` sum; the "return of capital" copy is static (D6) | correct route |
| `#corrected`, `#corrected-popover`, `#corrected-wf-popover`, `#original-popover` | re-read after 201: `trail` (original, reversal, their lines, who, when) | page load |
| `#refused-*` | §4 table | correct route |
| D12, the hand dialogs' (i) note | none: copy and markup only in `EntryDialog`/`OpeningDialog`/`AdjustDialog` | — |

**Dialog and D3.** The correction dialog is a new `apps/web/src/lib/transactions/CorrectImportDialog.svelte`. It is built from `LineGrid.svelte` (locked bank rows, then manager lines, account picker over `accounts`) and the hand dialog's correction header and Description field. `ReviewDialog.svelte` is **not** in the build's diff, so D3's "Memo" → "Description" rename does not ride and goes to POLY-218 as a follow-up. If the frontend finds it must edit `ReviewDialog.svelte`, the rename rides in that same diff.

**D5:** an imported entry is correctable only when it has a line on an account with `custodial_account_id IS NULL`. **D9:** agreed: Adjust balance is the remedy for a wrong bank figure, and F2 admits it because the raw row's day is feed-covered. **D10:** no change: the built General Ledger page has no journal-entries list (`apps/web/src/routes/general-ledger/` serves the chart only), so nothing gains Correct entry there. D6, D8 and D11 stand as recommended.

## 7. Who builds what (sub-issue `paths`)

| Role | Owns |
|---|---|
| backend-lead | `packages/db/migrations/0056_correct_imported.sql`, `packages/db/migrations/meta/**`, `packages/ledger/src/{import-correct,manual-reads,reads,errors,index}.ts`, `packages/posting/src/{list,checks}.ts`, `apps/web/src/routes/api/v1/entities/[id]/journal-entries/[entryId]/correct/+server.ts`, `apps/web/src/lib/api/{schemas,registry}.ts`, `apps/web/src/lib/server/journal.ts`, `apps/web/openapi/openapi.json`, `infra/backup/restore-lib.sh` (three trigger names) |
| frontend-lead | `apps/web/src/lib/transactions/{CorrectImportDialog,PostedList,TransactionsView,LineGrid,types,requests,refusals}.*`, a new imported-row popover beside `ManualPopover`, `apps/web/src/lib/journal/{EntryDialog,OpeningDialog,AdjustDialog,copy}.*` (D12), its own e2e specs |
| qa-engineer | `tests/db/**` (new `correct-import*.test.ts`; `posting-tables-db`, `posting-gates-db`, `drill-trigger-list`, `feed-catalog`, pgTAP `02_rls_catalog`/`11_poly_app_grants` and a `poly_journal` definer pin), `tests/infra/backup/**`, web unit tests (`rows.ssr`, `posted`, `manual-contract`, `openapi-contract`), the e2e acceptance spec |
| ux-designer | `docs/DESIGN/**` (the `#refused-import-check` state; D11 fold) |
| architect / seceng | `process/cairn/reviews/POLY-219/**`, `docs/ARCH/**` / `docs/SECURITY/**` |

The test seam qa writes against first: `correctImportEntry` from `@poly/ledger`, and the route body above. `tests/db/helpers/posting.ts` `handPost` posts single and grouped entries.

## 8. Assertions that would pass a wrong build (do not write them this way)

1. "The correction answers 201": that passes if only some drafts moved. Assert every draft of E has `entry_id = R`, with a count equal to the bank rows, on a **grouped** entry of at least 2 rows (T1).
2. "R's bank line equals the raw amount": that passes if the request supplied it correctly. Call `correctImportEntry` with a body carrying extra bank amount and memo fields (cast) and assert R's bank lines equal E's byte for byte (T14).
3. "a posted draft is frozen" staying green: that passes a role-only exception. Add moves **as `poly_journal`** (`SET ROLE` in a test transaction) to a non-replacement, off an entry reversed earlier, and with a memo change, each refused with that exact text (T3–T5).
4. The X4 tests on a one-draft entry: they pass a `LIMIT 1` move. Use at least 2 drafts.
5. The quick change shows a toast: that passes a new `manual` reclassification. Assert R is `import`, `replaces_entry_id = E`, and E is reversed.
6. The Corrected badge is visible: that passes on stale data. Assert the row carries the new Journal ID and E's number is absent from Posted.
7. A viewer has no Correct entry: that passes if nobody does. Run the manager and viewer cases in one spec, and assert the viewer's JSON trail has no `actorId`, not only the hidden button.
8. `bank_account_closed` answers 409: also assert the journal counter is unchanged (no reversal written).
9. R inserted before V is refused: assert the exact X5a text, not just a failure (T15).
10. `ERROR_CODES` grew: assert the two names, not only the length 56.

`import_check` is reachable only by a race (unmeasured). Test the route mapping with a thrown error carrying a gated message, and say so in the test name.

## 9. Staging read

Done read-only on staging, recorded on POLY-219.md @ `6727fba3`. It ran against container `polycarpic-staging-postgres-1` (the staging form; the prod project name does not apply there). The query is:
```
SELECT count(*) FROM public.draft d WHERE d.entry_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = d.entity_id AND r.reverses_entry_id = d.entry_id);
```
The result was 0, but staging holds no journal entries, so the read proves nothing about a populated ledger; the tests carry X4.

## 10. Size

The inventory's figure stands at $112 and 64 gate cycles (unmeasured). The X5 form adds one function and one grant, and leaving `check_manual_entry` alone saves a 130-line replacement; net zero.

## Addendum 1 (against seceng-conditions.md @ `e3df155d`)

- **SC1, log schema.** `packages/config/log.schema.json:54`: `entry_kind`'s enum becomes `["entry", "opening", "adjustment", "import"]`. That file joins backend-lead's paths in §7. T12 asserts the line carries `entry_kind: 'import'` and no `dropped`.
- **SC7, the D1 in-place confirm.** It uses the `NewAccountDialog.svelte:41` form: `CONFIRM_DELAY_MS = 600`.
  - The confirm ignores any activation within 600 ms of its rendering. It also disables itself before the request.
  - The drawing does not change.
  - Test: a double click on a picker option sends zero requests; a later single click sends one.
  - [red if: the confirm takes the second click].
- **SC12, a description the hand text rule refuses.** It shows on the quick change.
  - The page runs the same rule as `checkField(…, true)` (1 to 500 NFC code points, not blank, no `TEXT_CONTROLS` character) on `row.description` before it shows `#quick-confirm`.
  - When it fails, the confirm offers no Post. It says the description must be edited first, with one action that opens Correct entry with Description marked invalid. ux-designer draws this as `#quick-desc`.
  - The server still answers 400 `invalid`, which reaches the existing generic error only if the page check is missed.
  - Nothing is cut or rewritten silently.
  - Test: a row whose description is only spaces offers no quick Post, and the dialog opens with the field marked.
- **§9** is replaced above by the read as done.

## Addendum 2 (Q1 withdrawn; POLY-219.md @ `c55ea647`)

A bank-linked ledger account cannot be made inactive. L1 (`0052:371`) refuses it, and no other path can set it: there is no INSERT grant on `inactive_at`, `custodial_account_id` cannot be updated, and `custodial_account` has no state column. So the closed-bank-account case is removed:
- A line on an inactive account still meets `journal_line_postable` (`0054:231`) and answers 409 `import_check`.
- `correctable` becomes `'yes' | 'transfer'`.
- Counts now: `ERROR_CODES` back to 55 (§2.6). All other counts stand. §4's `bank_account_closed` row, §5's `closed` value, §6's `#popover-closed` row and §8.8 are void.
- **backend-lead:**
  - `packages/ledger/src/import-correct.ts:77` (the throw, and `inactive` dropped from `BankLine` if unused);
  - `errors.ts:6` (the code);
  - `manual-reads.ts` `bankLinesOf` (`inactive` if unused);
  - `packages/posting/src/{checks.ts:203, list.ts:258}`;
  - `apps/web/src/lib/server/journal.ts:48`;
  - `apps/web/src/lib/api/{schemas.ts:240, registry.ts:178}`;
  - `apps/web/openapi/openapi.json`, regenerated.
- **frontend-lead:** the `closed` branches in the correction model, the popover and the quick cell; the `bank_account_closed` refusal and its copy.
- **qa:**
  - `tests/db/correct-import-routes.test.ts:118–125` (the Q1 case) is deleted;
  - `apps/web/src/lib/api/manual-contract.test.ts:60–61` becomes 55 with `import_check`, and asserts `bank_account_closed` is absent;
  - `apps/web/src/lib/transactions/correct-import.test.ts:24, 82–85` drop the `closed` rows;
  - `tests/db/helpers/import-correct.ts:7` (the comment).
- **ux-designer:** `docs/DESIGN/styled-screens/correct-imported.html` (`#popover-closed`, `#refused-closed`, and the header list at lines 12 and 16) and `design-system-spec.md:982` (the refusal row).
