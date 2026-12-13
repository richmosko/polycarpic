# POLY-220 qa: fixture changes

Every fixture changed (or added) so a test can run is listed here. A fixture changed to make a test pass is a finding.

| Where | What | Why |
|---|---|---|
| `tests/db/helpers/feeds.ts` `plantRange` | Superuser transaction with `SET LOCAL ROLE poly_journal` writes one version. | The guard admits no other writer (SC2). Used for ended ranges, gaps, overlaps and corrupt shapes the product cannot reach. Never used to open a range the product can open. |
| `tests/db/helpers/feeds.ts` `joinProvider` | Superuser `UPDATE provider_account SET custodial_account_id`. | A second provider account in one custodial range is reachable only through the backfill (the map refuses to join an open range, `feed_open`). |
| `tests/db/helpers/feeds.ts` `connectionIn` | Superuser `UPDATE provider_connection SET state` (`unlinking`, then `unlinked` with `unlinked_at`). | A connection in a non-linked state without the unlink route, for `link_unavailable`. |
| `feed-hand.test.ts` `ranged()` | Maps the provider account by superuser UPDATE, then plants the range. | The boundary cells need an exact `[S, E)` shape per account; the route path is covered in `feed-map.test.ts`. |
| `feed-move.test.ts` `B6` case | Superuser UPDATE of a provider account mapping, then a planted open range after an end. | A second range on one account. |
| `feed-ranges.test.ts` NoSeq case | Deletes and restores one `app.entity_write_seq` row as superuser. | The FOUND assert (SC2). Restored in `finally`. |

No existing test fixture has changed yet. Re-pins (ruling §8, pins-review part B) are listed below as they land.

## Re-pinned existing files

Each is a change to what a fixture plants, made so that a test written for the old build meets the new rule; none loosens an assertion.

| File | Change | Why |
|---|---|---|
| `helpers/adjust.ts` `openOrExtend` | Plants a started range through `plantRange` (poly_journal), where it once moved the first raw row. | The feed start is the stored range; no writer but the definers touches it (ruling §3.4). |
| `posting-bulk.test.ts`, `connections-tombstone-post.test.ts` | A `world` wrapper plants a backfilled range from 2000-01-01; the tombstone helper inserts the identity marker of the connection's linker. | A locked account takes no import without a range; an ended version needs an actor (the actor CHECK). |
| `export-write-seq.test.ts`, `helpers/export.ts` | `fill` plants a range; the seq test uses a fresh savings custodial. | Same reason. |
| `apps/web/tests/e2e/linked-fixtures.ts` | Each fed account gets a started range (poly_journal); Savings is a backfilled range from Feb 10 (the legacy shape V12 needs); a new "Closed Savings" has an ended feed. | Same; the old fixture's feed was "the first raw row". |
| `feed-backfill.test.ts` `plantHand` | Records every journal trigger mode, disables the user triggers of both tables for its own transaction, restores each mode after commit, and throws if any is left disabled. | A 0054 world's hand lines on a locked account are what the new migration must refuse; the later rules would refuse the plant itself. |

## Definer-body plant (seceng-build-review §3 @ 670d4816)

`feed-identity.test.ts` removes `v_kind IS DISTINCT FROM 'session'` from `app.map_provider_account` and `app.move_feed_start` with `CREATE OR REPLACE` as a superuser on the per-file clone, inside `open()`'s BEGIN, never committed. Each plant connection ends in `finally`. After both end, a fresh superuser read compares, for both definers, the body (still holds the check), `prosecdef`, the owner and `proacl` with a snapshot taken in `beforeAll`; the behavioural check (42501 "no user in context") is repeated for map and move. The file has no `.concurrent`.
