# POLY-216 gate run (qa-216), tip 3b154ece

## 1. tests/db, every file once (one process, not sharded)
- 179 files, 4458 tests: 4442 pass, **15 fail**, 1 skipped. Wall 467 s (7.8 min) for the whole suite; CI runs it as three shards with a 15-minute cap each, so the unsharded local time is about half of one shard's cap.
- Skipped: `web-server-limits.test.ts` "a client that reads one byte every 20 s…" (pre-existing skip, not a POLY-216 one).
- Failed files with no failed test: none. All 15 failures are in 9 files:
  - **Test-side pins (14, fixed in the commit that carries this file, not yet rerun):** chart-migration (+1 account, 3200), custodial-seed 3 and ledger-append-only 3 (base chart 17 → 18; the helper CHART gains 3200; the append-only scratch count 19 → 20), ledger-numbering (check_import_opening on journal_entry was not in the intended-table map), chart-routes 2 (rows gain `canAdjust`, `feedStart`; a viewer's are off/null), custodial-api (page load gains `linked`, `entryAccounts`), manual-entry-reads 2 (entry accounts gain `systemKey`; ManualRow gains `custodial`, `signedAmount`), posting-list (review row gains `adjustmentMatch`, `beforeOpening`).
  - **Build-side (1): matrix.test.ts "every row … is well formed".** Row `adjust-duplicates-read` in `packages/tenancy/permission-matrix.json` has `tables: ["public.raw_transaction"]` with `db: false`; the validator requires `tables` empty exactly when `db` is false (tests/db/helpers/matrix.ts:45). Fix: `"tables": []` (backend-216 owns the file).
- Slowest new files (wall inside the parallel run): reconciliation-seed 1.7 s, adjustment-routes 1.5 s (53 tests), journal-entry-marked-restore 1.1 s, import-opening 1.0 s, closed-accounts-markers 0.9 s; the rest under 0.6 s. The slowest files of the suite are old: web-server-timers 60 s, export-caps 47 s, provider-deadline 32 s.

## 2. e2e, the whole suite, fresh web build
- 399 pass, 0 fail, 0 skipped, 0 flaky. Wall 316 s (5.3 min). Slowest: second-step-reauth 68 s, viewer-gate 55 s (both old); linked-entries.spec.ts (23 tests) about 55 s.

## 3. tests/layers with apps/web/.svelte-kit and apps/web/node_modules/$app moved aside (restored after)
- `node scripts/layers/check.mjs` clean; vitest 17 files, 1300 tests, all pass. Wall 21 s.

## 4. Seeds outside tests/db against 0054's CHECK, revokes and F2 (read, no container)
- **tests/infra/backup/ledger-seed.ts (FINDING, CI-only suite):** `post()` inserts `journal_entry` rows with no `source_ref` (lines 15–16; used for the five entries of seed-A, two of seed-B and the one of seed-T, and the replacement `rp`). `journal_entry_marked` (CHECK, never NULL) refuses a NULL marker, so `seedLedger` will fail on its first insert in the backup drill tests (global-setup). It also needs the S1 pairing for the replacement (`rp` replaces `en`: same marker as the original). A fix is a `source_ref` column in `post()`: `'manual'` fits only if Suspense (`cash`), Sales and Fees pass the hand predicate (L3/M1), which I cannot check without the CI container run; `'import'` needs a draft link per entry. Left unedited: I would be guessing; the backup tests run only in CI here.
- tests/infra/backup (other files): no inserts into the four tables. They count rows and entities (`SEED = {entities: 2, entries: 7, lines: 16}`); the 3200 seed adds one `ledger_account` per live entity, which none of them counts (read, not run).
- apps/web/tests/e2e fixtures: review-fixtures.ts and chart-fixtures.ts insert import_batch / raw_transaction as the superuser (the revokes are poly_app's); custodial-fixtures and export-fixtures post `'opening'` with the guards off/on (the §9 exemption); linked-fixtures.ts inserts raw rows as the superuser; journal-entry.spec.ts inserts one ledger account as the superuser. The whole e2e suite passes, so none is refused.
- packages/import/src/ingest.ts inserts import_batch / raw_transaction as `poly_worker`; the revoke is on `poly_app` only. packages/ledger/src (chart.ts, custodial.ts, entry-sql.ts) are the package writers: covered by the db suite.
- infra/postgres/gate-check.sql and infra/backup/restore-lib.sh both name the new definer and trigger (`check_import_opening`, `journal_entry_47_import_opening`).
- F2: no seed outside tests/db posts an adjustment.

## Closing runs (qa-216), tip 4142c057
- **e2e, whole suite, fresh build:** 398 pass, 3 fail, 3 skipped, 0 flaky; wall 319 s (CI cap: see ci.yml; local well inside). The 3 reds were all TEST-SIDE, in linked-entries.spec.ts, none build-side: two (opening refusal count, opening lines) counted every opening on the entity and now saw Savings's fixture opening; one expected the old "Dated before…" wording where the build (and ux's design) say "Dated on or before…". Fixed in the commit that carries this section (counts scoped to Primary Checking's ledger account; wording updated).
- **linked-entries.spec.ts alone, once, after the first fix:** 27 pass, 1 fail: the "backfilled row" cell's sentence now matched two rows (Savings's Rent and Rent Backfill, strict mode). Test-side again; I scoped it to the Rent Backfill row. A second rerun was refused by the permission classifier (beyond the grant), so **that cell and the two scoped cells are not re-run after the final edit**: needs one more linked-entries.spec.ts run.
- **tests/layers, `.svelte-kit` and `node_modules/$app` aside (restored):** 17 files, 1300 tests, all pass; 20 s. `check.mjs` clean.
- **tests/db, the last read on the final code:** adjustment-routes 59, import-opening 15, manual-entry-reads 20, posting-list 32 = 126 pass, 0 fail; 14 s.
