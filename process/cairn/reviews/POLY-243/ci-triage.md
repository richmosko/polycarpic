# POLY-243: triage of CI run 50597100106 (on 0b25482cb)

Red jobs: cairn, db (1)–(3), e2e chromium-1, and app (which only rolls the other jobs up). The db shards hold 54 failing tests, 18 in each.

| Class | Count | Owner | State |
|---|---|---|---|
| (a) old pins on 5000, the 18 base rows or the long names | 32 | qa | fixed |
| (a′) migration-chain worlds that 0067's postconditions refuse | 22 | qa | fixed (form below) |
| (b) real faults: web | 2 | frontend | fixed by 855c8aaf3, which was not in this run |
| (b) real faults: 0067 or the readers | 0 | n/a | none |
| (c) cairn lint | 1 | lead | open |

## (a) old pins, 32 tests

| File | Tests | Cause → fix |
|---|---|---|
| chart-templates-rows | 15 | The template file's parent 5000 is now 5010. CORP_LABELS investment 5000 → 5010. BASE_GROUP_NAMES now holds the short names (K7). Pins at lines 37, 51, 80–83, 132–139 changed. |
| custodial-seed | 5 | CHART (helpers/custodial.ts) now has Expenses 5000, with 5010, 6000 and 7000 under it and the short names; 18 → 19 rows. |
| chart-templates | 3 | The person file's parent 5000 is read as 5010; the root set and the level-1 set now use 5010. |
| ledger-append-only | 3 | The account count goes 20 → 21 (19 base rows + 2 seeded). |
| chart-seed | 2 | 18 → 19 rows; the group numbers 5000 → 5010. |
| chart-preview-routes | 1 | The investment group's name is read on 5010, not 5000. |
| chart-templates-backfill | 1 | BASE_GROUP_NAMES now holds the short names (helper change). |
| chart-routes | 1 | Five roots, not seven. |
| reconciliation-seed | 1 | BASE_COUNT 18 → 19. |

## (a′) migration-chain worlds, 22 tests

Each of these tests plants a world at an older migration, then runs the chain to head, and 0067 aborts on that world:

- **feed-backfill (12 tests):** P9 fires on the plant `'${1500+n}'` under cash 1100, which is out of tree order. The plant now uses `1100+n`, inside cash's block, so the world is product-shaped and the run still reaches head.
- **ledger-chain-backfill (6 tests) and reconciliation-seed (3 tests):** SC16 fires on a tombstone that keeps its accounts.
- **posting-migration (1 test):** P5 fires on the planted root `1-800` at 0038.

Per architect-243's ruling on this section, all four now reach head with their worlds replanted in shapes 0067 accepts:

- **The two tombstone files:** the tombstone is made as the purge leaves it (SECURITY ruling SC16(a)). After `purged_at` is set, `poly_purge` deletes its accounts.
- **posting-migration:** `1-800` is planted under the old assets root `1`. After 0050 it reads 1000-800 under 1000. The CHECK test's replacement moves the parent to 1000.

Each refusal keeps one test, in chart-reshape-migration (its SC16, P9 and P5 plants).

**Question for backend-243 and architect-243.** P5, P9 and SC16 abort the migration on any such row in real data. Has staging been read for:

- an out-of-block number;
- a non-system root;
- a tombstone that keeps rows?

If not, 0067 could abort on deploy.

## (b) web, 2 tests

- e2e chart-templates.spec.ts:253 and :278 could not find `Expand 5200 Fiduciary fees`, because the expense groups started closed.
- 855c8aaf3 opens the groups at the start (`startClosed` skips `isGroup`). That commit was not in this run, so the e2e still needs a run to confirm.

## (c) cairn, 1 test

- `test_live_tracker_reports_zero_title_or_description_warnings` fails on POLY-257, whose description is empty. The lead filed it.
- `cairn check` at the tip also warns on POLY-258 and POLY-259 (added after this run), and on POLY-243f. These are the lead's.

## Consequential errors

`custodial_feed_current` and `journal_chain` "does not exist" appear only because those tests' migration runs aborted.

## Run 2: CI run 50598947013 (on 9da27dea3)

Only db (1) was red; app is red only because db (1) was. 9 tests failed.

- **feed-backfill (8 tests), my fault (a′):** the P9 comment I put inside the SQL template literal commented out the rest of the line, `RETURNING id`, so the statement ended early (42601, syntax error at end of input). The comment now sits above the statement.
- **reconciliation-seed (1 test, "the base template carries it once", SC13):** 18 vs 19. At 9da27dea3 the run still stopped before 0067. 5b179e33a, which reaches head, covers it.

Both files pass locally: 27 of 27.
