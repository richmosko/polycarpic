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

_none yet_
