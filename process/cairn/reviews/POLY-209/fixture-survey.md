# POLY-209: fixtures that create a trust or business (record of Addendum 1 §4 and Addendum 2)

Every edit adds `chart_template = 'bare'` (raw INSERT) or `chartTemplate: 'bare'` (API) with the comment `POLY-209: bare keeps this fixture's chart as before 0060`. qa-engineer-209, 2026-12-15.

## Edited: Addendum 1 §4 (13 files)

`tests/db/helpers/{chart,ledger,founder,invitation,job,locked,tenancy,chain,connections,export,posting}.ts`, `tests/infra/backup/ledger-seed.ts`, `apps/web/tests/e2e/chart-fixtures.ts` (Chart Trust, Accounts Co). `helpers/chart.ts` `entityOfType` names bare for a trust only; its business goes through `helpers/ledger.ts` `scratchEntity`.

## Edited: Addendum 2 §2

- e2e (13 fixtures + serve.ts; the survey's 14 counted this loop's own chart-templates-fixtures.ts): combine, connections, correct, custodial, dashboard, entities, export (Harbor Co, Harbor Empty), journal, linked, offers, passkey (Second Co), review, ungroup fixtures; `serve.ts` (Shared Co). dashboard and entities create through one helper by type: bare for a trust or business, NULL otherwise.
- tests/db (23 files, 31 sites): auth-method-hold 302; custodial-api 37, 122, 166; custodial-create-form 26; export-definers 39, 223; export-head 49; export-recheck-route 75; export-recheck 34; export-write-seq 61; identity-marker 75, 362; import-fault-500 57, 129; import-link-post 74; import-link 28, 150, 162; last-method-guard 30; ledger-chain-verify 336; ledger-chain 135; ledger-numbering 195; offers-api 27; second-step-challenge 184; second-step-gates 62; second-step-reset 94; second-step-screens 314, 324; tenancy 58 (`scratch`); wrappers 35.

The survey's "45 tests/db files" was a grep count. 22 of them are not head-schema fixture creates. They are listed below.

## Unchanged, by Addendum 2 §3 (the action under test keeps the product default)

- `entities-api.test.ts`: every create is the request under test (validation, origin, content type, list order).
- `identity-marker.test.ts` 382 (the INSERT's own refusal code); `second-step-challenge.test.ts` 222 (the create is the raced statement); `tenancy.test.ts` 224, 260, 277 (the INSERT or UPDATE is refused, the refusal is the test).
- `custodial-seed.test.ts` 57: a Business inserted under replica, asserting `total(e) = 18` ("what a new Business gets"). **It goes red on 0060 (18 + 70) and is reported, never edited.**

## Unchanged: they run at a migration before 0060, where the column does not exist

account-migration (0052), chart-migration (0050), custodial-backfill (0035, its replica insert included), ledger-migration (0034), posting-migration (0039/0040), reconciliation-seed (0054, "Born After" included), migration-0022, ledger-chain-backfill (0042), feed-backfill (0055).

## Not creates (the word `trust` in layout data)

account-suggest, combine-reads, correct-import-reads, custodial-api 245, export-page, locked-routes 154, manual-entry-reads, posting-list, ungroup-cut, ungroup-reads.

## Count by folder (commit 7b9dcabe; its message says 14 e2e fixtures, the right count is 13)

tests/db 23 files (31 sites); apps/web/tests/e2e 13 fixtures + serve.ts; 37 files edited by Addendum 2, 13 by Addendum 1 (in 9581d54e).

## Follow-up

A shared fixture helper for these creates is tooling for POLY-187 (Addendum 2 §2).
