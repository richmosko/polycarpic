# POLY-223 ruling: combine posted imported entries, on chain version 2 (architect)

Rules to: the lead's picks on POLY-223.md @ `8f5c3ea8` (O1–O10, D1–D12, each the recommended form), the inventory @ `fae3dc70`, the designer's open points and drawing @ `23b4feae` (`docs/DESIGN/styled-screens/combine-entries.html`, 22 states), and seceng's POLY-222 preconditions P10–P14, P16–P19 (POLY-222 `seceng-preconditions.md`). Tree read at `8f5c3ea8` (migrations through 0057). Numbers marked (unmeasured) gate nothing. seceng's conditions on this sha may change §2 and §3; nothing is built before them.

## 1. What is built

A manager selects two or more live `import` entries O1…On of one entity and one posting date on Posted and combines them. In one transaction the ledger writes a reversal Vi of each Oi, then one entry R (`import`, `replaces_entry_id` NULL, dated as the Oi) that holds every draft of every Oi, a copy of every Oi's bank lines, and the manager's lines from the body, then one link row per Oi. From the migration on, every new chain row is version 2, whose canonical form also carries the entry's originals. No raw row, draft field or bank line changes except each draft's `entry_id`.

**D5 (exact match): ruled not to apply.** Ungroup needs `pairBankLines` because it separates bank lines from each other and must know which draft goes with which line. Combine moves every draft and every bank line of every original into one entry: no line is separated from its draft, so no pairing is needed and a swap cannot happen. L4 (`0052`) still checks R's bank lines against its drafts' rows as a multiset. `#select-unmatched` is not built; ux-designer removes it. No `combinable` flag is added to `PostedRow`.

**D7 (matched transfers): ruled combinable.** A transfer entry is a live `import` entry with bank lines and no manager line (`correctable: 'transfer'`). Its legs become bank lines of R; nothing about it needs a rule the other originals lack. P14 holds for it as for any original. The bar's fifth reason is not built.

## 2. Database: migration `0058_combine_imported.sql` (one file, custom)

Runs as `poly_owner`, definers as `poly_journal`, as 0056 and 0057 do. Order: (1) the link table, its grants, policies and RLS; (2) its triggers; (3) X2 widened; (4) the mover widened; (5) the chain writer at version 2 and the version guard; (6) the verifier functions re-created; (7) postconditions.

**2.1 The link table `public.journal_entry_original`** (drizzle: `packages/db/src/schema/ledger.ts`; meta snapshot follows):
- Columns `entity_id uuid NOT NULL`, `entry_id uuid NOT NULL`, `original_id uuid NOT NULL`. Primary key `(entry_id, original_id)`; `UNIQUE (original_id)` (an original is combined once); `CHECK (entry_id <> original_id)`.
- Foreign keys `(entity_id, entry_id)` and `(entity_id, original_id)` → `journal_entry (entity_id, id)` (the pair `draft_entry_fk` uses, `0039:69`). Both ends carry one entity.
- `ENABLE` and `FORCE ROW LEVEL SECURITY`. Grants and policies, the `journal_chain` set (`0042:13–18,88`; `0044:193`) plus an insert for `poly_app`: `poly_app` SELECT `USING (entity_id = any (app.visible_entities()))` and INSERT `WITH CHECK (app.has_role(entity_id, 'manager'))` (the `journal_line` form, `0034:32–34`); `poly_journal`, `poly_verify` and `poly_purge` SELECT `USING (true)`; `poly_purge` DELETE `USING (true)`. No UPDATE for anyone.

**2.2 Its triggers** (all `ENABLE ALWAYS`):
- `journal_entry_original_05_refuse` (statement, UPDATE OR DELETE) → `app.refuse_journal_statement()`; `_90_append_only` (row) → `app.refuse_journal_row()`; `_91_no_truncate` → `app.refuse_truncate()`: the `journal_line` triple (`0034:100–102`).
- `_95_write_seq_ins`, `_upd`, `_del`: the export's write-sequence triggers, as each of the 16 exported tables has (`0044`; `export-write-seq.test.ts:168`).
- `_15_check` BEFORE INSERT and `_49_count` DEFERRABLE INITIALLY DEFERRED constraint trigger AFTER INSERT, both → one new `poly_journal` definer `app.check_entry_original()`, `SET search_path = ''`, EXECUTE revoked from PUBLIC and granted to no one after the triggers exist (the 0056 form).
  - BEFORE (TG_WHEN): refuse with 23514 unless **R** (`NEW.entry_id`) is `import`, `reverses_entry_id IS NULL`, `replaces_entry_id IS NULL`, `created_txid = pg_current_xact_id()`, and has no `journal_chain` row (a chained R takes no link: 42501, the `journal_line_chain_guard` text form); and unless **the original** (`NEW.original_id`) is `import`, `reverses_entry_id IS NULL`, has `posting_date` equal to R's, has a reversal written in this transaction (`v.reverses_entry_id = NEW.original_id AND v.created_txid = pg_current_xact_id()`), and is not the `replaces_entry_id` of any entry. Every read carries `entity_id = NEW.entity_id`.
  - AFTER, deferred: R has at least 2 link rows; else 23514 `journal entry % combines fewer than two entries`.
- X4 (`draft_49_entry_live`, `journal_entry_49_reversed_drafts`, unchanged) refuses at commit any draft left on a reversed original, so R holds every draft (P14) without a new check.

**2.3 X2 widened** (`CREATE OR REPLACE app.refuse_posted_draft()`, invoker, `poly_owner`; diff against `0056:18–36`). In the first EXISTS, `r.replaces_entry_id = OLD.entry_id` becomes `(r.replaces_entry_id = OLD.entry_id OR EXISTS (SELECT 1 FROM public.journal_entry_original o WHERE o.entity_id = OLD.entity_id AND o.entry_id = r.id AND o.original_id = OLD.entry_id))`. Everything else byte for byte. The move therefore needs the link row before the drafts move (§3.2 order).

**2.4 The mover widened** (`CREATE OR REPLACE app.route_import_drafts(uuid, uuid[])`; diff against `0057:45–80`; signature, grants and SC3 pin unchanged):
- Step 2 reads the successor with `s.replaces_entry_id IS NOT NULL` replaced by `(s.replaces_entry_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.journal_entry_original o WHERE o.entity_id = s.entity_id AND o.entry_id = s.id))`, and sets `v_originals uuid[]` to `ARRAY[s.replaces_entry_id]` when it is not NULL, else the link rows' `original_id`s.
- Step 5: `… AND entry_id = ANY (v_originals) …`. The refusal text is unchanged when `replaces_entry_id` is set (`a draft named is not a draft of journal entry %`, the original); for a combine it reads `a draft named is not a draft of an entry journal entry % combines` (R).
- Steps 1, 3, 4 byte for byte.

**2.5 Chain version 2** (P11, P12; O2, O5):
- **Canonical form v2** (ENCODING.md gains §v2; v1 text unchanged): E1 `alg_version` (text `2`); E2–E12 as v1; E13 the line count; **E14 the originals count** (text, `0` for an entry that combines nothing); **E15… each original id** (`uuid::text`), ascending by uuid (byte order of the lowercase text, so a text sort in the encoder agrees); then L1–L10 for each line as v1. Seed and link rule unchanged.
- **Writer** (`CREATE OR REPLACE app.chain_entry()`, diff against `0042:370–445`): E1 `'2'`; after E13 the originals block read from `public.journal_entry_original WHERE entity_id = v_entry.entity_id AND entry_id = v_entry.id ORDER BY original_id`; insert `alg_version` 2. It fires deferred at commit, after every link row of the transaction; a link row after chaining is refused (§2.2). So the encoded set equals the table's rows for that entry (P10), with no separate set check: a row added, removed or swapped later is refused at write and is a `hash_mismatch` to the verifier.
- **Guard** (O5-C): `journal_chain_10_version` BEFORE INSERT, `ENABLE ALWAYS`, → new invoker `app.chain_version_guard()` (owner `poly_owner`, `SET search_path = ''`): `NEW.alg_version <> 2` → 23514 `journal chain rows are written at version 2`. The CHECK `journal_chain_alg_version_check` becomes `alg_version IN (1, 2)` (drop and add; reads every `journal_chain` row once, none can fail: all are 1).
- **Restore:** `pg_restore` loads data before post-data, so the guard and the link triggers do not fire on a restored v1 row (checked at `restore-lib.sh:237`).

**2.6 Verifier** (O4-A):
- `packages/ledger/chain/verify-v1.sql` stays byte for byte, for instances with no link table.
- New `packages/ledger/chain/verify.sql`: verify-v1.sql with (a) the known set `k.alg_version NOT IN (1, 2)` for `unknown_alg`; (b) each entry's canonical built by **its own chain row's version**: E1 is that version's text, and the E14/E15 block is present only when it is 2. An unchained entry is `entry_unchained` whatever its canonical; a link of unknown version reports `unknown_alg` first (rank 4 < 7). `downgrade` (`:91`) is unchanged and now reachable. Written from ENCODING.md, sharing no code with the writer.
- `app.verify_chain(uuid)` (`0042:121–`) and `app.recheck_export(uuid, bigint, text)` (`0044:334–`) are re-created embedding `verify.sql` byte for byte between `-- BEGIN packages/ledger/chain/verify.sql` / `-- END …` markers. Owners, grants, settings unchanged.

**2.7 Postconditions** (catalog only, as `poly_owner`): the link table has RLS enabled and forced; its 8 triggers and `journal_chain_10_version` are `tgenabled = 'A'`; `check_entry_original` and `chain_entry` are `poly_journal` definers with `search_path=""`; exactly one `poly_journal` definer has `UPDATE public.draft` and it is `route_import_drafts` (0057's check, kept); the CHECK's definition reads `IN (1, 2)`; `chain_entry`'s `prosrc` contains no `, 1)` insert of version 1 (match the insert's VALUES list).

**2.8 Rows that already exist.** No row is written. The CHECK reads every `journal_chain` row and cannot fail. The link table starts empty; no stored hash is rewritten; existing chain rows stay v1 and verify under `verify.sql` as v1. Staging holds no journal entries, so the staging read proves the migration runs only.

## 3. Ledger

**3.1 Body** `ImportCombineBody = { entryIds: string[]; description: string; lines: ManualLine[] }` in new `packages/ledger/src/import-combine.ts`. `lines` is Correct entry's manager-line form (`import-correct.ts` `checkBody`), with **0 lines allowed** (O8).

**3.2 `combineImportEntries(tx, entityId, body)`**, steps in order:
1. **Shape:** 2 to 200 `entryIds`, UUIDs, no id twice; `description` passes `checkField(…, true)`; 0 to `MANUAL_MAX_LINES` lines, each as `checkBody`. Else `LedgerInputError('invalid')`.
2. **Role:** `checkRole` (`import-correct.ts:43`).
3. **The originals, read as the caller** (RLS), ordered by journal number: `id`, `journal_number`, `posting_date`, `source_ref`, `reverses_entry_id`, `reversed`. Any id not found (unknown, malformed, another entity's), any not `import` or a reversal, or two posting dates: 422 `combine_entries` (one body; P7). Any reversed: 409 `already_corrected` with `journalNumber` of the first such original by journal number.
4. **Lines and drafts, as the caller:** each original's lines (`import-correct.ts:70–76` query, keyed by entry) and drafts (`entity_id`, `entry_id = ANY`). Each original's bank lines are its custodial lines; an original with none: 422 `combine_entries`. Total drafts > 200 (D8): 422 `combine_entries`.
5. **Balance:** the body lines' signed sum (cents) equals minus the sum of every bank line; else 422 `unbalanced`. With 0 lines this passes only when the bank lines sum to zero (O8).
6. **Writes, in `atSavepoint`:**
   - For each original by journal number: `writeReversal(Oi)`; 23505 on `journal_entry_reverses_entry_id_key`: 409 `already_corrected` with Oi's `journalNumber`.
   - `insertEntry({ postingDate, description, sourceRef: 'import' })` with no `replaces`.
   - One `INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id)` of every original (as `poly_app`; §2.1 policy).
   - `routeImportDrafts(R, every draft id, ordered by id)` — one call, ≤ 200.
   - Under the counter lock: the body lines' accounts through `accountFacts` (`import-correct.ts:124`): inactive → 422 `inactive_account { line }`; off P1 → 422 `not_postable { line }`.
   - `insertLines(R)`: every original's bank lines copied (account, currency, native, base, fx_rate, memo), by original journal number then the original's line order (D9); then the body lines in body order.
7. Returns `{ reversals: { entryId, journalNumber }[] (original order), entry: { entryId, journalNumber } }`.

**3.3 Trail read** (`entryTrails`, `manual-reads.ts:247–278`):
- The `up` walk takes as parents of an entry its `replaces_entry_id` **and** its link rows' `original_id`s (`UNION ALL` of the two in both the anchor and the recursive step). Depth limit 100 stays. `UNIQUE (original_id)` keeps it a tree.
- An original's `successors` (`replacedBy`) also lists the entry that combines it (`UNION` with `journal_entry_original o2 WHERE o2.original_id = o.id`), same JSON shape.
- `TrailEntry` gains `depth: number` (1 = an immediate original or its reversal). Sort: depth, then the journal number of the original the row belongs to (a reversal belongs to the entry it reverses), reversal before original. `ManualTrailEntry` maps it unchanged; no actor at any depth for a viewer (P18, the `list.ts` mapping).
- The page's badge: **Combined** when the live entry has two or more `role: 'original'` entries at depth 1; else Ungrouped when the depth-1 original's `replacedBy.length > 1`; else Corrected.

## 4. Posting and route

- New `packages/posting/src/combine.ts`: `combineEntries(tx, entityId, body)` = `combineImportEntries`. `PostedRow` is **unchanged** (D5); the bar's reasons are computed in the page from rows it already has (§5).
- **Route** `POST /api/v1/entities/{id}/journal-entries/combine` (new `apps/web/src/routes/api/v1/entities/[id]/journal-entries/combine/+server.ts`), the `/ungroup` handler form: `readCappedBody(…, JOURNAL_BODY_MAX_BYTES)`, `limit('entry')` (P16), lower-cased id, `withSession` → `combineEntries`; commit-time gate `journalRefusalGate` → 409 `import_check`; else `answerJournalRefusal`, which reads `by`/`at` of the named original's reversal for `already_corrected`.
- `schemas.ts`: `journalCombineBody = z.strictObject({ entryIds: z.array(z.uuid()).min(2).max(MAX_GROUP_ROWS), description: handText, lines: <the /correct import body's line array schema>.max(MANUAL_MAX_LINES) })` with `.min(0)`; `journalCombined = z.strictObject({ reversals: z.array(handPosted).min(2), entry: handPosted })`; `ERROR_CODES` gains `'combine_entries'`; `recheckBody.head.alg_version` becomes `z.union([z.literal(1), z.literal(2)])` (inventory §2; every post-cut-over export head is 2).
- Log: `journal.import_combined` with `entity_id`, `draft_count` (1–200), `entry_count` (originals, 2–200). Both properties exist in `log.schema.json:56–57`; no schema change.
- Registry: one operation; `openapi.json` regenerated.

| HTTP | Body | When | State |
|---|---|---|---|
| 201 | `{ reversals, entry }` | done | `#combine-done` |
| 400 | `invalid` | shape | `#refused-generic` |
| 403 | `forbidden` | viewer, or role lowered mid-request | `#refused-generic` |
| 404 | `not_found` | non-member, locked seat, unknown entity | `#refused-generic` |
| 409 | `already_corrected` `{ journalNumber, by?, at? }` | an original already reversed | `#refused-changed` |
| 409 | `import_check` | a commit-time import check refused (race, unmeasured) | `#refused-generic` |
| 413 | `too_large` | body over the cap | `#refused-generic` |
| 422 | `combine_entries` | an id not this entity's live imported entry, two dates, an original with no bank line, over 200 bank transactions | `#refused-generic` |
| 422 | `unbalanced` | lines do not balance the bank lines | in-dialog, as Correct entry (`#combine-off` stops it first) |
| 422 | `inactive_account` / `not_postable` `{ line }` | line's category, under the lock | in-dialog, as Correct entry |
| 429 | `too_many` | rate limit | as Correct entry |
| — | no response | network | `#refused-network` |

## 5. The 22 states, each to a route and a data source

All Posted data is the existing `GET` page load (`postedRows`, `list.ts`) unless stated; "client" means computed in the page with no request.

| # | State | Route | Data |
|---|---|---|---|
| 1 | `#posted` | page load | rows; tick box on the first row of each `entryId` when the page's role is manager or owner |
| 2 | `#select-two` | client | selected `entryId`s; bar text from those rows' `journalNumber` and `bankLines.length` |
| 3 | `#select-three` | client | as 2 |
| 4 | `#select-one` | client | fewer than 2 selected |
| 5 | `#select-dates` | client | more than one distinct `postedDate` among selected rows (G3 makes it the entry's date) |
| 6 | `#select-hand` | client | a selected row has `kind: 'manual'` |
| 7 | `#select-unmatched` | — | **not built** (D5) |
| 8 | `#viewer` | page load | role viewer: no tick box, no bar |
| 9 | `#posted-empty` | page load | no rows (existing) |
| — | over the cap (D4, D8; no hash) | client | Σ `bankLines.length` of selected entries > 200 |
| 10 | `#combine` | client | bank lines: each selected entry's `bankLines` (path, side, amount, memo) labelled with its `journalNumber`, D9 order; carried lines: the entries' `lines` (`LineDTO`) summed per `accountId`, zero sums and memos dropped; description pre-filled by `entryDescription(payees of the selected rows, date)` (`checks.ts`) |
| 11 | `#combine-about` | client | static |
| 12 | `#combine-lines` | client | `LineGrid` |
| 13 | `#combine-off` | client | Correct entry's balance check; server `unbalanced` backs it |
| 14 | `#combine-zero` | client | bank sum 0, no carried line; sends `lines: []` |
| 15 | `#combine-posting` | `POST …/combine` | in flight |
| 16 | `#combine-done` | 201, then page reload | toast from the response's `entry.journalNumber` and the selection's numbers (D12); R's rows with badge Combined (§3.3) |
| 17 | `#combine-done-popover` | page load | R's `postedBy`, `postedAt`, `trail` (depth-1 originals with their reversals' numbers; D10 hides the reversal legs) |
| 18 | `#original-popover` | page load | the original's trail entry, `replacedBy` = R (§3.3), as Ungroup's original popover |
| 19 | `#viewer-combine-popover` | page load | as 17, actor as `{ kind: 'manager' }` (P18) |
| 20 | `#refused-changed` | 409 `already_corrected` | `journalNumber`, `by`, `at` (D11) |
| 21 | `#refused-generic` | 400/403/404/409 `import_check`/413/422 `combine_entries` | code only |
| 22 | `#refused-network` | no response | — |

## 6. Chain consumers (inventory §2)

- **Export:** `exportTables` picks the link table up from the catalog (17 tables). `packages/ledger/export/lists.json` gains `public.journal_entry_original: [entity_id, entry_id, original_id]`; `export.ts` `orderBy` orders it by R's journal number, then `original_id`. A v2 head is rebuildable from the file alone (journal_entry, journal_line, journal_entry_original rows).
- **Backups, DR12:** `restore-lib.sh` `chain_check` reads `to_regclass('public.journal_entry_original')` on each instance before preparing: NULL → `verify-v1.sql`, else `verify.sql`. The PASS line ends `… chained and verified (verify.sql)` or `(verify-v1.sql)`; a missing chosen file is the existing `(verifier file missing)` FAIL. `CHAIN_SQL` becomes two paths. `LEDGER_TRIGGERS` gains the 9 triggers of §2.2 and §2.5 (138 → 147); `drill-trigger-list.test.ts` holds it equal to `pg_trigger`. `tests/infra/backup/laptop.ts` copies both files.
- **Gate check:** `infra/postgres/gate-check.sql:118–119` gains `('app.check_entry_original()', 'poly_journal')`; `packages/db/sql/definers.json` gains `{ "function": "app.check_entry_original()", "owner": "poly_journal", "execute": [] }`.

## 7. Standing guards the build trips (counted at `8f5c3ea8`)

| Guard | Now | After | Who |
|---|---|---|---|
| Migration files | 58 | 59 | backend |
| `poly_journal` definers (`correct-import-catalog.test.ts:21–24`) | 28 | 29 (+ `check_entry_original`) | qa |
| Of those with `UPDATE public.draft` | 1 | 1 | qa |
| `poly_app` EXECUTE set | unchanged | unchanged (no new callable) | — |
| `LEDGER_TRIGGERS` | 138 | 147 | backend; qa (`drill-trigger-list`) |
| Exported tables (`export-lists.test.ts:51`, `export-write-seq.test.ts:169`) | 16 | 17 | qa |
| `ERROR_CODES` | 57 | 58 | backend; qa asserts the name |
| Registry operations (`method:`) | 42 | 43 | backend; qa (`openapi-contract`) |
| `definers.json` | — | + 1 | backend |
| RLS catalog (`pgtap/02_rls_catalog.sql`) | — | + the table's 7 policies | qa |
| Chain: `verify-v1.sql` bytes | — | unchanged | qa asserts |
| `DB_AREAS` (`infra/ci/changes.mjs`) | — | + each new db test | qa |

## 8. Assertions that would pass a wrong build (and what catches it)

1. **"Verify is ok after a combine"** passes a writer that ignores the originals (v1 form labelled 2) if the verifier makes the same mistake. Catch: v2 vectors from qa's independent encoder (`chain-encoder.ts` v2 branch, written from ENCODING.md) include a combine of 2 and of 3 originals and a plain entry (E14 `0`); the trigger's stored hash equals the vector, and a link row swapped (planted by superuser) gives `hash_mismatch`.
2. **"alg_version is 2"** on rows a test just wrote passes a cut-over that applies only to combine rows. Catch: a plain posting, a hand entry and a correction after the migration are all 2 (P11).
3. **"Old rows verify"** passes if the migration re-hashed them. Catch: the chain rows' `entry_hash` before and after the migration are byte-equal on a seeded entity, and `verify-v1.sql`'s bytes are unchanged (file hash pinned).
4. **"The downgrade test is red with `:91` removed"** passes if the 1,2,1 chain is caught by `hash_mismatch` instead. Catch: assert the code is `downgrade` at 3, then remove `:91` and assert it is no longer `downgrade` (POLY-189 item 5); the planted v1 row must carry a correct v1 hash for its position.
5. **"Combine refuses a foreign entry"** with a 404 passes a build that leaks which ids exist. Catch: unknown, malformed and another entity's id give byte-identical 422 `combine_entries` bodies.
6. **"Every draft is on R"** passes a build that moved drafts but left one original un-reversed. Catch: every original has exactly one reversal, no draft links a reversed entry, every raw row stays `posted` with `dedup_hash` unchanged (P1, P2).
7. **"Reconciled balance unchanged"** summed over all accounts passes a line copied to the wrong custodial account. Catch: per custodial account, before = after.
8. **A link row test inserted by a superuser** passes when RLS/trigger checks are missing for `poly_app`. Catch: as `poly_app` in a session, inserting a link row for R not made this transaction, for an original not reversed this transaction, of another date, of another entity, a hand entry, R = original, a chained R, and a second combine of one original: each refused with its text; and `SET CONSTRAINTS ALL IMMEDIATE` before the link insert refuses (R chained first).
9. **The mover test using only ungroup** passes a widening that admits any import entry. Catch: route drafts of O1 to an import entry made this transaction with a link row naming O2 only: refused; drafts of an original to R before its link row exists: refused (X2).
10. **"Zero-sum accepted"** passes a build that writes a $0.00 manager line. Catch: R has exactly its bank lines and no other line; `correctable: 'transfer'`.
11. **The export test reading a pre-cut-over fixture** passes a recheck body still `z.literal(1)`. Catch: export after a post-migration posting, recheck it through the route: 200 `unchanged`.
12. **The drill passing on a post-cut-over dump only** hides the old-backup break. Catch: a pre-0058 dump restored and checked with the new checkout: `PASS … (verify-v1.sql)`; a mixed chain: `PASS … (verify.sql)`; `verify.sql` removed: FAIL `(verifier file missing)` on the instance that needs it.
13. **Trail tests on a one-original fixture** pass a walk that still follows `replaces_entry_id` only. Catch: a 3-original combine has 3 depth-1 originals; then ungroup R and combine again (O10): chain `ok`, trail depth 2 present.
14. **A count-only `ERROR_CODES` assertion** passes a misspelled code. Catch: assert the name `combine_entries`.

## 9. Who builds what (sub-issue `paths`)

| Role | Paths |
|---|---|
| backend-lead | `packages/db/migrations/0058_combine_imported.sql`, `packages/db/migrations/meta/**`, `packages/db/src/schema/ledger.ts`, `packages/db/sql/definers.json`, `infra/postgres/gate-check.sql`, `packages/ledger/chain/{ENCODING.md,verify.sql}`, `packages/ledger/export/lists.json`, `packages/ledger/src/{import-combine,manual-reads,chart-types,export,errors,index}.ts`, `packages/posting/src/{combine,index}.ts`, `apps/web/src/routes/api/v1/entities/[id]/journal-entries/combine/+server.ts`, `apps/web/src/lib/api/{schemas,registry}.ts`, `apps/web/src/lib/server/journal.ts`, `apps/web/openapi/openapi.json`, `infra/backup/restore-lib.sh` |
| frontend-lead | `apps/web/src/lib/transactions/{CombineDialog.svelte,CombineDialog.css,combine.ts,PostedList.svelte,TransactionsView.svelte,LineGrid.svelte,requests.ts,refusals.ts,types.ts}`, `apps/web/src/lib/journal/ImportPopover.svelte`, `apps/web/tests/e2e/combine.spec.ts`, `apps/web/tests/e2e/expected-waits.json` |
| qa-engineer | `tests/db/**`, `tests/infra/backup/{drill.test.ts,laptop.ts}`, `infra/ci/changes.mjs`, `packages/ledger/chain/vectors-v2.json`, `packages/ledger/src/chain-vectors.test.ts`, `apps/web/src/lib/export/download.test.ts`, `apps/web/src/lib/transactions/combine.test.ts`, web unit contract tests, `apps/web/tests/e2e/export.spec.ts` |
| ux-designer | `docs/DESIGN/**` (remove `#select-unmatched` and the fifth reason; the over-cap reason) |
| architect / seceng | `process/cairn/reviews/POLY-223/**`, `docs/ARCH/**` / `docs/SECURITY/**`, `packages/tenancy/permission-matrix.json` (seceng: Combine, enforced by RLS insert + `check_entry_original`) |
| devops (or the lead names who) | `docs/INFRA/**` DR12 text |

`ledger-chain-text.test.ts` is split by qa: v1 vectors are planted as chain rows (the `journal_chain_10_version` guard disabled by the test superuser inside the planting transaction) and judged by both verifiers; v2 vectors are produced by the trigger. The seam qa writes against first: `combineImportEntries` from `@poly/ledger`, `combineEntries` from `@poly/posting`, the route body above, and raw SQL as `poly_app` for §2.2.

## 10. Size

Inventory §6: about $126 (unmeasured), against POLY-222's measured $80.08. D5 (no pairing, no `PostedRow` flag) takes a little off frontend and qa.

## Addendum 1 (seceng's conditions @ `f3fe7735`; the designer's fold @ `6e309e17`)

- **A1.1 (SC2) Order.** Wherever the originals block is built, it is ordered by the `uuid` value (`ORDER BY original_id`) or by its text `COLLATE "C"`. Text under the database's default collation is never used. This covers the writer, `verify.sql` and the export's `orderBy`. The encoder sorts the lowercase text by code unit.
- **A1.2 (SC4) Uncovered link rows.** `verify.sql` adds a finding `hash_mismatch` at a link row's `entry_id` journal number when that entry's chain row is not version 2, and at 1 when the entry does not exist in `$1`'s entity. No new code. Every link-table read in `verify.sql` carries `entity_id = $1`.
- **A1.3 (SC7) Picker.** A restored instance with no link table runs `verify-v1.sql`, which reports any alg-2 row there as `unknown_alg`, so DR12 FAILs. The drill test asserts this.
- **A1.4 (SC8) §3.2 step 3.** The originals read carries `e.entity_id = ${entityId}::uuid` explicitly, as well as RLS. Every id not found under that filter is 422 `combine_entries`. This is checked before the reversed check, so another entity's reversed entry is 422, never 409.
- **A1.5 (SC9) §2.2 BEFORE.** The original must also have `created_txid <> pg_current_xact_id()`. An original made in this transaction is refused with 23514 `journal entry % was written in this transaction and cannot be combined`.
- **A1.6 §5 row 7** is `#select-cap`: client, Σ `bankLines.length` of the selected entries > 200. The "over the cap" row below it is void.
- **A1.7 (SC11) Purge.** No purge path exists in the tree. It is POLY-114's. SC11 is a role-level test: as `poly_purge`, on a tombstoned entity holding a combined entry, delete the link rows, then the lines, the chain rows and the entries. Each delete succeeds, and the entity ends with no rows. §2.1 also grants `poly_purge` `SELECT, DELETE` on the link table, beside the policies. The tombstone exemption of `refuse_journal_row` applies to the link table's `_90` trigger, as it does to `journal_line`'s.

The ruling is frozen after this addendum.

## Addendum 2 (DR9 on backups taken before 0058; qa-engineer-223's finding)

- **A2.1 The problem.** DR9 requires every trigger in `LEDGER_TRIGGERS` to be armed. This loop adds 9 triggers (138 → 147), so a backup taken before 0058 and restored with the new checkout FAILs DR9. §8.12 asked only that DR12 passes on such a backup.
- **A2.2 Each trigger carries the migration that adds it.** In `infra/backup/restore-lib.sh`, each of the 9 new entries in `LEDGER_TRIGGERS` gains the suffix `@59`, the number of migration files once 0058 exists: for example `public.journal_entry_original:journal_entry_original_15_check@59`. An untagged entry is always required, as today. `ledger_check` reads the instance's migration count, `SELECT count(*) FROM drizzle.__drizzle_migrations`, before L4. It then requires exactly the entries whose tag is at most that count; untagged entries are always required. A count that cannot be read is the existing "could not be read" FAIL. A later loop that adds a ledger trigger tags it the same way.
- **A2.3 The record and the schema must agree.** On each instance, DR9 FAILs with `"$inst: the migration record (N) and the schema disagree (journal_entry_original …)"` when the count is at least 59 and `public.journal_entry_original` is absent, or the count is below 59 and the table is present. DR12's verifier choice (§6, A1.3) stays keyed on the table, so after this check the two keys agree.
- **A2.4 The DR9 PASS line** ends `…, $k of $K ledger triggers armed (migrations: N); newest entry …`. K is the number required at that migration count: 138 before 0058, 147 after it.
- **A2.5 Tests (qa).**
  - `drill-trigger-list.test.ts` strips the `@n` tags before comparing the list with `pg_trigger`, and asserts that the 9 tagged entries are exactly the 9 of §2.2 and §2.5.
  - A pre-0058 dump restored with the new checkout: `PASS DR9 … 138 of 138 … (migrations: 58)` and `PASS DR12 … (verify-v1.sql)`.
  - A post-0058 dump with `journal_chain_10_version` dropped: FAIL DR9 naming that trigger.
  - Plants: the tag filter inverted, so the pre-0058 row goes red. A post-0058 dump with the link table dropped (the count is still 59): FAIL on A2.3. Each red is read for its own text.
- **A2.6 What a tampered backup can reach.** A backup is checked exactly as strictly as the schema it claims to have: a pre-0058 backup never had these 9 triggers. A dump rewritten to look pre-0058 (migration row 59 deleted, link table and the 9 triggers dropped) would also need no v2 chain row, or A1.3's DR12 FAILs. Such a dump can hold only rows written before the cut-over, or none after it. This is the same reach as a whole-dump rewrite today, so the Principal is not asked to accept a new risk.

Agreed by seceng-223 before push. The ruling is frozen again after this addendum.

## Addendum 3 (the trail is not a tree; qa-engineer-223's finding @ `5e0bf5ed`)

- **A3.1 Correction to §3.3.** "`UNIQUE (original_id)` keeps it a tree" is false. An ungroup gives one original several successors, so after O10's round trip (combine A, B into R1; ungroup R1 into S1, S2; combine S1, S2 into R2) R1 is an ancestor of R2 along two paths. The walk is over a DAG.
- **A3.2 Each entry once.** In `entryTrails`, the recursive `up` CTE uses `UNION` (not `UNION ALL`) over `(head, id, depth)`. The rows read from it are then reduced with `DISTINCT ON (head, id) … ORDER BY head, id, depth`, so each ancestor appears once per head, at its smallest depth, with its reversal (the reversal row joins the kept original row). §3.3's sort and badge rules apply to the reduced rows. In the case above R2's trail holds S1, S2 at depth 1 and R1 at depth 2, once.
- **A3.3 Cost.** With `UNION ALL` the paths through k ungroup-and-combine rounds grow as 2^k before any dedupe. With `UNION` on `(head, id, depth)` the CTE holds at most one row per ancestor per depth, and the depth limit stays 100. So per head it is bounded by (ancestors × 100), each row one indexed lookup on `replaces_entry_id` or the link table's PK (unmeasured). qa adds one 10-round chain (combine, ungroup, combine, …): each ancestor appears once in the head's trail. Under `UNION ALL` that case holds 2^10 path rows, so it is also the cost guard.
- **A3.4 What reads the trail.** Only the Posted read (`postedRows` → `entryTrails`). The chain writer, both verifiers, the export, its head and recheck, and the drill read tables, never the trail. None changes.
- **A3.5 Exposure (SC12).** The reduction removes repeated rows only and adds none. Every row is still read under the caller's RLS with `entity_id` filters, and the viewer mapping (no actor at any depth) is unchanged.

Agreed by seceng-223 for SC12 before push.
