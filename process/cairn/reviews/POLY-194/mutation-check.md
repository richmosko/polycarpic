---
kind: review
issue: POLY-194
sub-issue: POLY-194f
author: qa-engineer
base: b24337fd (tests) over backend 795bce69
---
# POLY-194 mutation check (qa)

Each guard was mutated once in the qa worktree (never committed; the file was restored after each run) and the file that pins it was run on the real database. "Failed" names the test and the assertion that failed, read from the run, not only that the file went red.

| # | Mutation | File run | Result | First failing assertion |
|---|---|---|---|---|
| M1 | mint reads `xmin` again, not `created_xid` | import-created-xid | 3 red | T1 "earlier transaction, updated in the minting transaction": got the step-up refusal where `job grant mint refused` was wanted (the xmin check lets a touched row through); the state and restore cases fail the same way |
| M2 | mint drops `created_at = now()` | import-created-xid | 1 red | T1 "N13 the restore case": `step_up_required` where `job grant mint refused` was wanted |
| M3 | mint drops `state = 'linked'` | import-created-xid | 1 red | T1 "N13 state": same shape; the row inserted as `unlinking` was minted past the precondition |
| M4 | `unlink_connection` leaves the grant's jobs alone | import-unlink | 4 red | T5 `expected '{import_poll}' to be '{connection_revoke}'` (also T7, T7 concurrent, T10) |
| M5 | state trigger raises nothing | import-unlink | 4 red | T16 each refused pair: `expected null to match { code: 42501, message: 'connection state change refused' }` (one pair reaches 23514 instead) |
| M6 | `finish_unlink` leaves the sealed columns | import-unlink-finish | 1 red | T9 "it clears a credential that exists": the four columns are not NULL (the CHECKs refuse the unlinked row) |
| M7 | a manager may unlink any link | import-unlink | 1 red | T6 "a manager on another manager's link": the call succeeded (`at: 'none'`) where `not_found` was wanted |
| M8 | `unlink_connection` skips the step-up check | import-unlink | 1 red | T6 "a stale step-up": the call succeeded (`at: 'none'`), including for the unknown connection id |
| M9 | `unlink_connection` skips `seat_locked` | import-unlink | **0 red** | see finding 1 |
| M10 | production refusal removed from the link route | import-persona-link | 1 red | N11 "production": `fake` answered 201 where 400 `invalid` was wanted |
| M11 | GET: `canMap`/`canLink` true for everyone | connections-list-route | 2 red | T13 viewer: `expected true to be false` on `canLink` (and in the production case) |
| M12 | GET: `canUnlink` ignores the linker | connections-list-route | 1 red | T13 manager: `canUnlink` true on another manager's link |
| M13 | GET: `canUnlink` true for viewers | connections-list-route | 2 red | T13 viewer: `canUnlink` not false |

## Findings

1. **M9 is an equivalent mutant, not a weak test.** `app.has_role` (0043) already returns false for a seat-locked caller (`THEN NOT app.seat_locked(...)`), so the explicit `seat_locked` term in `unlink_connection` is belt and braces: the locked-owner case is refused `not_found` by the role check first. The locked-owner test stays as the pin for the outcome; no test can tell the two terms apart. seceng may want to know the term is redundant.
2. **A first draft of T16 was vacuous.** It ran the UPDATE as `poly_owner`, which sees no connection row under forced RLS, so the UPDATE changed zero rows and "allowed" cases passed with no trigger at all. It now runs as the superuser under `session_replication_role = replica` (an ENABLE ALWAYS trigger still fires) and asserts the row count on the allowed moves. The first M-run of M8/M9 also found my mutation anchored on the mint's `step_up_fresh` term, not the unlink's; the table above is the corrected run.
3. **Not mutation-checked here:** the revoke worker job (unit test only), the requester-standing term of `job_targets` (T10 passes against the build; I did not mutate it), `enter_job`'s admission of `connection_revoke`, and the web client keepalive exemption (its planted-copy case is red in the test itself).
