# POLY-216 qa: fixtures changed to make the build's guards testable (each with its reason)

| File | Change | Reason |
|---|---|---|
| tests/db/helpers/ledger.ts `seedAccounts` | the two accounts hang under the `assets` root and the `income` group (tax tag `ordinary_income`) | `postEntry` now writes `manual`; L3 admits only an account with a parent (no-parent fixtures failed it) |
| tests/db/helpers/ledger.ts `postEntry` | writes `source_ref` (default `'manual'`, `o.marker` to override) | SC1/SC8: every non-reversal entry carries a marker |
| tests/db/helpers/locked.ts `seedBooks` | its entry inserts `'manual'` | same; its accounts (Suspense, a tagged income category) already satisfy L3 |
| tests/db/pgtap/11_poly_app_grants.sql | 20 `INSERT` column rows on import_batch, raw_transaction, raw_transaction_payload removed | SC3: 0054 revokes them. `02_rls_catalog.sql` is NOT edited: its column allowlist is shared with poly_worker, which keeps these inserts (the ruling's §3 note to drop rows there does not apply; the policies are checked generically) |
| tests/db/import-policies.test.ts | the web "import_batch: a manager inserts" case now expects 42501 permission denied for manager and viewer | SC3 |
| tests/db/per-entity-lock.test.ts | write group `import` inserts a `provider_account` instead of an `import_batch` | poly_app no longer may insert the batch, so the lock test would have read a privilege refusal as the lock |
| packages/ledger/src/{input,entity-ids,posting-text}.test.ts | `sourceRef: 'import'` on the inputs | SC8: the marker is required (type) |
| packages/ledger/src/index.test.ts | export list gains `postAdjustment`, `duplicateCandidates` | the seam |
| tests/db/account-postable.test.ts, chart-postable.test.ts | the four closed system accounts (3100, Cash in Transit, 4100, 4200): a raw/manual entry is now REFUSED 23514 "takes no postings" (was: admitted for an unmarked entry) | R-46 closes: no unmarked entry exists, `manual` is refused by L3 |
| tests/db/account-inactive.test.ts | "dated next year" becomes "dated tomorrow (UTC)" | D1 bounds a `manual` date at today+1; the mutant it catches (balance filtered to <= today) is the same |
| tests/db/ledger-chain.test.ts | the correction's reversal is unmarked, its replacement `'manual'` | L0 / S1 |
| tests/db/ledger-tables.test.ts | the zero-base (FX) tests run with `journal_line_13_manual` and `journal_entry_45_manual` disabled via `withLineGuardOff`; `afterAll` pins `tgenabled = 'A'` | SC §4.1 exemption: no marker admits a zero-base line (L2/C1). DEVIATION from §4.1's "inside one transaction": the poly_app session is a separate connection, so the disable is bracketed (autocommit, ENABLE ALWAYS in `finally`) in a per-file cloned database, tests of a file run one at a time. seceng to accept or rule otherwise |
| tests/db/helpers/ledger.ts `seedAccounts` | names carry the counter | two calls in one entity collided on the sibling-name key |
