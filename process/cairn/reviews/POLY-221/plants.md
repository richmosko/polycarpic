# POLY-221 plants (qa-221)

A plant is a fault put into the code under test. The named cases are run against it and must go red. The plant is then reverted with `git checkout -- <file>`, and `git status --porcelain` read empty after each one. The control (no plant) passed on the same tree before each set of plants.

## C1 (seceng security-review.md SC1 to SC6), C6, C7: tests/db, tree b59435699 (the build at f5f520d0f and earlier, plus the tests)

Control: `tests/db/feeds-221.test.ts` 12/12 and `tests/db/feed-hand.test.ts` green. Runner: one vitest run per plant, `-t` on the condition's cases.

| Cond. | Plant (fault put in) | Case | Red assertion |
|---|---|---|---|
| SC1 a | the advisory-lock line deleted (feeds.ts) | SC1 | "one answer": two different custodialAccountIds (two accounts) |
| SC1 b | the route's withSession given `{ isolation: 'repeatable read' }` | SC1 | both 200: the second call is not 200 (a 500 from 40001) |
| SC2 a | `if (r.equal)` made `if (false && r.equal)` | SC2 | the replay is not the same account |
| SC2 b | `.toUpperCase()` removed from feeds.ts only | SC2 | **stays green.** The route upper-cases numberLast4 before the ledger is called, so the ledger's own upper-casing is a duplicate. |
| SC2 b' | `.toUpperCase()` removed from feeds.ts and the route | SC2 | the replay is not the same account |
| SC2 b (isolating) | `.toUpperCase()` removed from feeds.ts only, tree 60f241347 | SC2 below the route (createAndMapProviderAccount called directly with `cd34`) | "the second call creates nothing": `[true, true]`, expected `[true, false]`. The route case stays green, as above. Control green. |
| SC3 | the standing check (`has_role … manager`) deleted | SC3 | "viewer": the equal replay answers 200 with the mapping |
| SC4 | the route creates the account in its own withSession before the create-and-map | SC4 | "no custodial account": 4, expected 3 |
| SC5 | `p.entity_id = ${entityId}` dropped from the match | SC5 | 409 already_linked carrying B's custodialAccountId, expected 404 not_found. The plant leaks another entity's account id. |
| SC5 (non-member) | the same entity-bind plant, tree 60f241347 | SC5 for a manager of A alone | **stays 404, as required**: RLS hides B's row from a non-member, so RLS is the second barrier. In the same run the both-member SC5 case went red (409 already_linked with B's id). Control green. |
| SC6 | the 202af7c04 form: an equal replay with another start maps the kept account again | SC6 | 200, expected 409 already_linked |
| C6 | the lateral read names the range's own provider account only | C6 open range | `[null, 'Old feed', false]`, expected `[null, 'Linked feed', true]` |
| C7 | heldInfo's `{ noRange: true }` branch deleted | feed-hand C7 | `held` null, expected `{ noRange: true }` |
| C7 (G5 first) | the efd2f6e8d guard removed: a row with no range is held whatever G5 says, tree 6b8e186bc | posting-list C7: a card with no liability account and no range | `[card_account_missing, {noRange}]`, expected `[card_account_missing, null]`. Control green. |

**How SC1 holds the race.** It does not use pg_locks (tests/ci C5 bans cluster reads in parallel files). A hook on pg's `Client.query` marks the first call by its match read (`AS equal`) and holds back that client's COMMIT. It lets the COMMIT go when the second call sends its own advisory lock, or, in a build with no lock, its custodial INSERT. A safety timer of 10 s releases both waits. On the built tree, the race is held at the lock (`heldOn` = `lock`, asserted).

## C4: unit, apps/web copy.ts at 53060b238

Control: copy.test.ts green.

| Plant | Red cases |
|---|---|
| yesterday computed as now − 24 h, then the same calendar day | the 23-hour DST day (America/New_York, Mar 8 seen Mar 9 00:30) |
| yesterday as "less than 24 h ago" | both DST days, the local day before at its first minute, and frontend-221's own C4 pin |
| sameDay read in UTC | 7 cases: every yesterday case, two days back, New Year, both DST days |

## C8: the SC7 isolating case (apps/parser server.test.ts), replaced

The POLY-196 case streamed 65,536-byte frames and needed the relay to pause on a frame boundary, which depends on the pipe's read size. The new case has the child write its head and then stall, so the relay is on a boundary whatever size the pipe reads in. It then reads what was sent, and a `parser_timeout` end proves it took the boundary path. Plant: the connection deadline's timer does nothing (`setTimeout(() => undefined, …)`).

- macOS (vitest): red, "the server holds no socket 8 s after a 2 s connection deadline: expected 1 to be +0"; green without the plant.
- Linux 6.8 (node:26.12.0-slim, pinned digest, `--network none`; a plain-node copy of the case, with the plant mounted read-only over server.ts): control green 3 of 3, each with head then parser_timeout; plant red 3 of 3 (`left` 1). The old case on the same Linux runs: control green with no parser_timeout frame read (the destroy path), plant red 3 of 3.

## failure-reason (C8)

Plant: a 16th code `row_planted` in `IMPORT_FAILURE_CODES`. Red: "reads 15 recordable codes", "maps exactly the 15 recordable codes", and "row_planted has a sentence".
