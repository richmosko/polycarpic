# POLY-223 seam: the names qa's tests are written against (qa-engineer)

Pinned from `ruling.md` @ `a320dc0e` (with Addendum 1) and `seceng-conditions.md` @ `f3fe7735`. Where the ruling names a thing, this file repeats it; where it leaves a name or a text open, this file fixes it (marked **qa pin**). A builder who needs a pin changed says so to qa before building on another form; the tests follow this file.

## 1. Ledger: `@poly/ledger`

```ts
export interface ImportCombineBody { entryIds: string[]; description: string; lines: ManualLine[] }   // ManualLine from chart-types.ts
export interface ImportCombined {
  reversals: { entryId: string; journalNumber: string }[];   // one per original, original journal-number order
  entry: { entryId: string; journalNumber: string };          // R
  draftCount: number;                                         // qa pin: drafts moved, for the log only; the route never sends it
}
export function combineImportEntries(tx: Tx, entityId: string, body: ImportCombineBody): Promise<ImportCombined>;
```

Exported from `packages/ledger/src/index.ts`; module `packages/ledger/src/import-combine.ts`. `LedgerInputCode` gains `'combine_entries'`.

| Case (ruling §3.2) | Throws |
|---|---|
| shape: < 2 or > 200 ids, a non-uuid, an id twice, description fails `checkField(…, true)`, > `MANUAL_MAX_LINES` lines, a bad line | `LedgerInputError('invalid')` |
| entity id malformed, or caller not a member | `LedgerRefused` (`not_found`) |
| caller a viewer | `LedgerForbidden` |
| any id not a live `import` non-reversal entry of the path's entity (unknown, another entity's, a hand entry, a reversal), two posting dates, an original with no bank line, > 200 drafts | `LedgerInputError('combine_entries')`, no `journalNumber`, no `line` |
| an original already reversed (only after every id resolved in the path's entity, A1.4) | `LedgerInputError('already_corrected')` with `journalNumber` of the first such original by journal number |
| body lines do not balance the bank lines | `LedgerInputError('unbalanced')` |
| a body line's account inactive / not postable / custodial | `LedgerInputError('inactive_account' \| 'not_postable', …, { line })`, 1-based body line |

## 2. Posting: `@poly/posting`

`export function combineEntries(tx: Tx, entityId: string, body: ImportCombineBody): Promise<ImportCombined>` in `packages/posting/src/combine.ts`, re-exported from `index.ts`; it calls `combineImportEntries` and adds nothing.

## 3. Route

`POST /api/v1/entities/{id}/journal-entries/combine`, file `apps/web/src/routes/api/v1/entities/[id]/journal-entries/combine/+server.ts`.

- Body: `journalCombineBody = z.strictObject({ entryIds: z.array(z.uuid()).min(2).max(MAX_GROUP_ROWS), description: handText, lines: z.array(handLine).max(MANUAL_MAX_LINES) })`. qa pin: an id twice is 400 `invalid` (schema refine or ledger, either).
- 201 body: `journalCombined = z.strictObject({ reversals: z.array(handPosted).min(2), entry: handPosted })`; exactly the keys `reversals`, `entry`.
- Errors: the table at ruling §4, codes from `ERROR_CODES`. `'combine_entries'` is the one new name (57 → 58). Unknown, malformed and another entity's id give byte-identical 422 `{"code":"combine_entries"}` bodies (§8.5).
- `recheckBody.head.alg_version`: `1` or `2`.
- Registry: one operation (42 → 43); `openapi.json` regenerated.

## 4. Log

`journal.import_combined`, info, `service: 'web'`, written only on a 201. Fields beyond the logger's own: exactly `entity_id`, `draft_count` (= `ImportCombined.draftCount`, 1–200), `entry_count` (= originals, 2–200). No `dropped`; no id other than `entity_id`.

## 5. Database (raw SQL as `poly_app` in a session transaction)

Table `public.journal_entry_original (entity_id, entry_id, original_id)`; PK `journal_entry_original_pkey`, unique `journal_entry_original_original_id_key`, check **qa pin** `journal_entry_original_not_self` (`entry_id <> original_id`).

Triggers, functions: as ruling §2.2 and §2.5 (`journal_entry_original_05_refuse`, `_15_check`, `_49_count`, `_90_append_only`, `_91_no_truncate`, `_95_write_seq_ins`, `_upd`, `_del`; `journal_chain_10_version`; `app.check_entry_original()`, `app.chain_version_guard()`).

**qa pin: the refusal texts of `app.check_entry_original()`**, checked in this order (a reversal is not `import`, and a replaced original is reversed in an earlier transaction, so each check is reached alone only in this order), `%` the id named (R is `NEW.entry_id`, O is `NEW.original_id`). Each test asserts SQLSTATE and the text with the id filled in.

| # | Refused when | SQLSTATE | Text |
|---|---|---|---|
| C1 | R not an entry of `NEW.entity_id` | 23514 | `journal entry % is not an entry of this entity` (R) |
| C2 | R a reversal | 23514 | `journal entry % is a reversal and cannot combine entries` |
| C3 | R not `import` | 23514 | `journal entry % is not an import entry and cannot combine entries` |
| C4 | R has `replaces_entry_id` | 23514 | `journal entry % replaces an entry and cannot combine entries` |
| C5 | R not written in this transaction | 23514 | `journal entry % was not written in this transaction and cannot combine entries` |
| C6 | R has a chain row | 42501 | `journal entry % is chained` (the 0042 `journal_line_chain_guard` text) |
| C7 | O not an entry of `NEW.entity_id` | 23514 | `journal entry % is not an entry of this entity` (O) |
| C8 | O written in this transaction (A1.5) | 23514 | `journal entry % was written in this transaction and cannot be combined` |
| C9 | O a reversal | 23514 | `journal entry % is a reversal and cannot be combined` |
| C10 | O not `import` | 23514 | `journal entry % is not an import entry and cannot be combined` |
| C11 | O dated otherwise than R | 23514 | `journal entry % is not dated as the entry that combines it` |
| C12 | O is some entry's `replaces_entry_id` | 23514 | `journal entry % is replaced by another entry and cannot be combined` |
| C13 | O has no reversal written in this transaction | 23514 | `journal entry % is not reversed in this transaction` |
| C14 | at commit, R has fewer than 2 link rows | 23514 | `journal entry % combines fewer than two entries` (R) |

Others: an original combined twice in one transaction → 23505 on `journal_entry_original_original_id_key`; a non-manager insert → 42501 `new row violates row-level security policy for table "journal_entry_original"`; any UPDATE/DELETE as `poly_app` → refused by `_05_refuse`; version guard → 23514 `journal chain rows are written at version 2`; CHECK → 23514 on `journal_chain_alg_version_check`. The mover for a combine → 42501 `a draft named is not a draft of an entry journal entry % combines` (R).

## 6. Chain v2 vectors

`packages/ledger/chain/vectors-v2.json`, computed by an independent Python encoder from ENCODING.md and ruling §2.5 + A1.1 before any v2 SQL. Keys: `alg_version` 2, `seeds`, `equal` (pairs whose canonical bytes must be equal), `vectors[]` of `{ name, entry, originals (insertion order, unsorted), lines, prev_hash, canonical, entry_hash }`. Vectors: a plain entry (E14 `0`), a combine of two and of three originals inserted out of order, the three inserted sorted (equal bytes), a zero-sum combine, and a v2 row linking from the v1 file's number 3 (a mixed chain). The test-only `tests/db/helpers/chain-encoder.ts` gains a v2 branch judged against this file; the SQL never produced it.

## 7. Drill

`restore-lib.sh` DR12 PASS line ends ` (verify.sql)` or ` (verify-v1.sql)`; a missing chosen file keeps ` (verifier file missing)`.

## 8. Not pinned here

The page model `apps/web/src/lib/transactions/combine.ts` is settled with frontend-lead before the screen tests; its words come from DESIGN § Combining entries.
