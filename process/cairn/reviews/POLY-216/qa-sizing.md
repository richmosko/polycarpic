# POLY-216 qa sizing (tree at c2ccd413; method: grep over tests/ packages/ apps/ infra/, scripts in the session scratchpad)

## (a) Marked-entry CHECK
- Files writing an unmarked non-reversal entry: 41 (inventory §a.2, re-taken in part: 29 files hold a raw `INSERT INTO journal_entry`, 3 of them helpers).
- Through ONE shared helper:
  - `tests/db/helpers/ledger.ts` `postEntry` (+ `seedAccounts`, which must move under 1100/a tagged income category for L3): 19 files import and call it. One edit fixes all 19, but each of them must be re-run (marker 'manual' brings L-rules the tests never met).
  - `tests/db/helpers/locked.ts:160` (`seedBooks`): one edit.
  - Already marked, no change: `helpers/posting.ts` ('import'), `helpers/export.ts` ('import'), `helpers/manual.ts`.
- One-off: about 21 files / 38 raw sites (inventory), minus the 2 helper sites = ~36 sites in ~19 non-helper files; 3 replica-mode files (a CHECK still binds them); 2 e2e fixtures (custodial-fixtures, export-fixtures → postOpeningBalance + a raw row first); `ledger-posting.test.ts:34` 'src-1'; FX/zero-base lines in ledger-tables.test.ts (3 sites) need containment or a marker change.
- `EntryInput.sourceRef` required (SC8): 31 files call postEntry/postEntries/correctEntry; compile-level, mostly mechanical, one-off each (helpers/posting + export already pass 'import').

## (b) Revoke of poly_app INSERT (raw_transaction, raw_transaction_payload, import_batch)
- 15 files insert into those tables, but only 2 do it as poly_app: `import-policies.test.ts` (7 sites: rewrite to 42501 + worker positive) and `per-entity-lock.test.ts:65` (import write group: move to a non-app group or drop the row).
- 13 files seed as superuser (helpers import/posting/locked/export; e2e chart-/review-fixtures; export-write-seq, tenancy, posting-list, posting-migration, import-tables, chart-provider-category): unaffected. Shared helper edits: 0.
- Plus: pgtap 11 (~20 column rows) and 02 (3 policy rows), permission-matrix row `upload-csv-ofx` probes (manager deny), `packages/import/src/ingest.ts` is the worker: unchanged.

## Verdict
CHECK is the big item (~19 helper-fixed files + ~19 one-off + 5 special); the revoke is small (2 files + 2 pgtap + matrix). Full tests/db battery once locally at the end (new migration).
