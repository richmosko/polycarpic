# POLY-244 test seam (qa-244, 2026-12-17)

What the red tests hold the build to, by the lead's plan item. backend-244 settles any change here with qa-244 directly.

1. **Register link.** `KNOWN` in `tests/db/page-reads-plan.test.ts` is empty. The register then keeps 4 × own rows (floor 1,000) over all
   loops on the unanalyzed 12- and 24-month Persona books, like every other read.
3. **Read settings.** One entry point in `@poly/db`: `withEntityRead(handle, fn)`, which is `withSession` with `entityReadSettings` as its
   first statement. `tests/layers/poly-244-read-settings.test.ts` lists every `GET` in `apps/web/src/routes/api/v1/entities/[id]/**/+server.ts`
   and the `load` of dashboard, general-ledger, general-ledger/accounts/[accountId], transactions, custodial-accounts,
   custodial-accounts/connections, transactions/rules and settings/export. Inside each listed GET or load: no bare `withSession`, only
   `withEntityRead`. Exempt, each with its reason: members and invitations (no ledger table). No POST, PATCH or DELETE body calls it. A GET
   file in neither list is red.
4. **`LIVE`.** The exported `LIVE` in `packages/ledger/src/manual-reads.ts` carries `e.entity_id = ${entityId}::uuid` in its own text.
   `feeds.ts` has its own `LIVE` (`r.entity_id = e.entity_id`, a join with no constant); not in this test unless backend-244 brings it in.
5. **Chart read.** Rows over all loops on `journal_line`, summed over chartTree's statements, at most 1.5 × the entity's own lines, for a
   manager and for a viewer. Every chart field derived from the manager-only checks equal, row by row, to an SQL oracle on a seeded book.
6. **Ungroup race.** W runs `ungroupImportEntry` in an open transaction; then L starts. The test commits W at the first of:
   (a) L sends a statement containing `FOR UPDATE`, `FOR NO KEY UPDATE` or `pg_advisory_xact_lock`; (b) L's step-3 read (the `reversed`
   EXISTS on the original) returns, its result held back from L until W has committed. Either fix passes: the lock first, or a second read
   before `ungroup_groups`. L answers 409 `already_corrected`. A lock of another statement shape: tell qa-244 its text.
2. **Search without statistics.** A bound on rows over loops and shared buffers of `searchPosted` on the unanalyzed 24- and 48-month
   books, set from the parent's plans; written last.
