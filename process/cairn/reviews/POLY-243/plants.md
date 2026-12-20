# POLY-243 plants

qa-engineer. Each plant names the fault, how it is planted, where it runs, and the message it must fail on. A plant is read against a
green parent run. None touches the real `packages/db/migrations/0067_*.sql`: file plants rewrite a copy (`helpers/reshape.ts`
`at0066` + `plantMigration`), runtime plants swap a function body as the superuser and restore it in `finally` (`withBody`, which
asserts the restored md5; the file's `afterAll` asserts all three bodies and both guards' `tgenabled = 'A'`).

## File plants (tests/db/chart-reshape-migration.test.ts, "plants on the copy of 0067")

| Plant | Fault | Edit to the copy | Must fail on | Also asserted |
|---|---|---|---|---|
| SC5 | window B closed with plain ENABLE (mode O) | `ENABLE ALWAYS TRIGGER ledger_account_40_parent_lock` → `ENABLE TRIGGER …` (anchor counted: exactly once) | a message matching `P10`; no other P-check id in the output | rolled back: no `expenses` row, groups still roots at 5000 |
| P6 (SC13.6) | the old postable body left in place | the `CREATE OR REPLACE FUNCTION app.journal_line_postable()` … `$fn$;` block removed (counted once) | `P6` | rolled back |
| P2 (R6) | a `5000-NNN` account exists | the world gains `5000-001` under the investment group (shape guard off for the one insert) | `P2` | rolled back |
| SC16 | a purged entity still holds ledger rows | the holding entity tombstoned with its chart left | `SC16` or `purged` (pin tightened to backend's text) | no `expenses` row |

## Runtime plants (tests/db/chart-reshape-guards.test.ts)

Each case runs the write twice: under the plant it must be **accepted** (the fixture reaches the fault), then under the migrated body
it must be refused with the ruled SQLSTATE and text.

| Case | Plant (body from) | Under the plant | Under 0067 |
|---|---|---|---|
| SC13.1 / SC13.2 | `journal_line_postable` from 0054 | manual line on the untagged 7990 child / grandchild accepted | 23514 `journal line posts to account <id>, which takes no postings` |
| SC13.3 | same | import entry (handPost, no app gate) on the 7990 child accepted | same 23514 |
| SC13.4 | 0067's postable with `'expenses'` cut from its key set (pg_get_functiondef, anchor counted once) | line on an untagged row planted directly under Expenses accepted | same 23514 |
| SC13.5 | — (controls) | — | reversal of an old 7990-child line commits; tagged category under each group and Income takes a line; untagged asset takes a line |
| SC14 R3 | `ledger_account_shape` from 0063 | untagged poly_app insert under 5010 / 6000 / 7000 accepted | 23514 `ledger account <id> under a category group needs a tax tag` |
| SC14 M6 | `ledger_account_move_plan` from 0061 and shape from 0063 | move of the untagged 7990 grandchild under 6000 accepted | plan refused 23514 `… needs a tax tag` |

## Source plants (tests/db/chart-reshape-catalog.test.ts)

The SC1–SC3 window checker is run over a minimal correct pair of windows (passes) and over ten planted texts, each refused with its
own condition: `DISABLE TRIGGER ALL`, `DISABLE TRIGGER USER`, `session_replication_role`, another trigger named, plain `ENABLE`, a
window left open, the Expenses INSERT inside window A, an UPDATE matched by number only, no `ROW_COUNT` check, window A disabling
the parent lock too. Then it runs over the real 0067.

## Runs

Not yet run against a build: 0067 is not written at the tests-red sha. Results go here per sha.
