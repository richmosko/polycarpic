# POLY-220 qa run 11: the whole feed set on a0b392b2

One container run, 54.8 s (the db job's cap is read from `.github/workflows/ci.yml`; this subset is far below it).

| Set | Files | Tests | Failed | Owner |
|---|---|---|---|---|
| feed-ranges, map, move, hand, backfill, gate, catalog, races, races-owed, logs, hand-spans | 11 | 7 in hand-spans, the rest pass | 1 | backend-220 |
| chart-routes, connections-tombstone-post, export-write-seq, export-lists, import-persona-link, manual-entry-reads, posting-bulk | 7 | pass | 0 | n/a |
| tests/layers/feeds (no container) | 1 | 5 | 0 | n/a |

Db files total: 18 files, 383 tests, 1 failed, 382 passed.

## The one red

`tests/db/feed-hand-spans.test.ts` > "a manager reads the mover by name; a viewer reads { kind: manager } ...": a viewer's `moves[0].by` is `{ kind: 'former' }`; expected `{ kind: 'manager' }` (Addendum 6 line under it). Expected red until backend-220 pushes. The manager half of the test ran before the failing line: a manager reads `{ kind: 'member', name }`.

## Shown red on a plant this loop

Not repeated here; see `qa-run1-findings.md` for the earlier plants. New this stage: the never-fed card menu (web unit, red on the old `canAdjust` gate); the races and backfill plants assert every trigger they switch off is on again.
