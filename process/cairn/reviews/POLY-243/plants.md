# POLY-243 plants

qa-engineer. Each plant names the fault, how it is planted, where it runs, and the message it must fail on. A plant is read against a
green parent run. None touches the real `packages/db/migrations/0067_*.sql`: file plants rewrite a copy (`helpers/reshape.ts`
`at0066` + `plantMigration`), runtime plants swap a function body as the superuser and restore it in `finally` (`withBody`, which
asserts the restored md5; the file's `afterAll` asserts all three bodies and both guards' `tgenabled = 'A'`).

## File plants (tests/db/chart-reshape-migration.test.ts, "plants on the copy of 0067")

| Plant | Fault | Edit to the copy | Must fail on | Also asserted |
|---|---|---|---|---|
| SC5 | window B closed with plain ENABLE (mode O) | `ENABLE ALWAYS TRIGGER ledger_account_40_parent_lock` → `ENABLE TRIGGER …` (anchor counted: exactly once) | `0067 P10: `; no other `0067 <check>: ` in the output | rolled back: no `expenses` row, groups still roots at 5000 |
| P6 (SC13.6) | the old postable body left in place | the `CREATE OR REPLACE FUNCTION app.journal_line_postable()` … `$fn$;` block removed (counted once) | `0067 P6: ` | rolled back |
| P2 (R6) | a `5000-NNN` account exists | the world gains `5000-001` under the investment group (shape guard off for the one insert) | `0067 P2: ` | rolled back |
| SC16 | a purged entity still holds ledger rows | the holding entity tombstoned with its chart left | `0067 SC16: ` | no `expenses` row |
| SC17 | a working table left behind | `DROP TABLE app.p0067_post;` removed (counted once) | `0067 SC17: ` | rolled back |

## Runtime plants (tests/db/chart-reshape-guards.test.ts)

SC13 amended (security-ruling @ 633dd77e7), three runs per case. (a) Plant body in place, only the named sibling off
(`journal_line_13_manual` for manual, `journal_entry_40_import` for import), inside a rolled-back transaction: the line is **accepted**.
(b) 0067's body, same isolation: refused 23514 `journal line posts to account <id>, which takes no postings`, raised at the INSERT,
`err.where` naming `app.journal_line_postable()`. (c) The product path with every guard on: the same, postable first (12 sorts before 13,
pinned on the catalog). After (a) and (b) the sibling reads `tgenabled = 'A'`.

| Case | Plant (body from) | (a) | (b)/(c) |
|---|---|---|---|
| SC13.1 / SC13.2 | `journal_line_postable` from 0054 | manual line on the 7990 child / grandchild accepted | refused by journal_line_postable |
| SC13.3 | same | import line on the 7990 child accepted | refused by journal_line_postable; (c) through handPost, not check_import_entry |
| SC13.4 | 0067's postable with `'expenses'` cut from its key set (anchor counted once) | manual line on an untagged row directly under Expenses accepted | refused by journal_line_postable |
| SC13.5 | — (controls) | — | reversal of an old 7990-child line commits; tagged category in each group and Income, untagged asset, take a line |
| SC14 R3 | `ledger_account_shape` from 0063 | untagged poly_app insert under 5010 / 6000 / 7000 accepted | 23514 `… under a category group needs a tax tag` |
| SC14 M6 | `ledger_account_move_plan` from 0061 and shape from 0063 | move of the untagged 7990 grandchild under 6000 accepted | plan refused 23514 `… needs a tax tag` |

## Source plants (tests/db/chart-reshape-catalog.test.ts)

The SC1–SC3 window checker is run over a minimal correct pair of windows (passes) and over ten planted texts, each refused with its
own condition (statements inside a DO block are read without its framing): `DISABLE TRIGGER ALL`, `DISABLE TRIGGER USER`, `session_replication_role`, another trigger named, plain `ENABLE`, a
window left open, the Expenses INSERT inside window A, an UPDATE matched by number only, no `ROW_COUNT` check, window A disabling
the parent lock too. Then it runs over the real 0067.

## Runs

Tests-red runs (no 0067 on the tree): the window checker's self-tests pass 11/11; every plant case is red because the fixture cannot reach the fault without the reshape (the 7990 child's root is still `living_expense`). Plant results against a build go here per sha.

## Plants against the build (Validate)

Every plant above is red on its own message in CI run 50600326886 on 4657237f9. The migration plants assert that the output carries their own `0067 <check>: ` message and no other, and are inside `chart-reshape-migration.test.ts`, 37 of 37 passed (SC5, P6, P2, SC16 and SC17 included). The runtime plants are inside `chart-reshape-guards.test.ts`, 38 of 38. The checker's self-tests are inside `chart-reshape-catalog.test.ts`, 19 of 19. The SC17 plant was first read red on its own message at 0b25482cb; its first local read found nothing because the fired-check pattern excluded apostrophes, which 0b25482cb fixed. The K9 reads test (`chart-reshape-reads.test.ts`) was shown red locally with the reads.ts K9 predicate reverted: 2 of 3 failed on "Expenses › …" paths. With the file restored, 3 of 3 pass.
