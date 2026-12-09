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
| M14 | `job_targets` drops the requester's manager/owner standing | import-unlink | 1 red | T10 "a requester demoted to viewer": `no principal: expected [[…]] to deeply equal []` |
| M15 | `enter_job` admits any job kind | import-enter-job | 1 red | refusal 6 "a job not on the list": got `job grant refused` where `job verifier is not allowed` was wanted (import-unlink stays green: its refusals do not probe the list) |
| M16 | `job_targets` drops `state = 'unlinking'` alone | import-unlink-finish, import-unlink | **0 red** | equivalent: the open-request join already excludes a linked row, and a tombstone's request is done |
| M16b | `job_targets` drops `done_at IS NULL` alone | import-unlink-finish | **0 red** | equivalent: the state term excludes the tombstone |
| M16c | both terms dropped | import-unlink-finish | 1 red | T8 tombstone test, added in this round: `job_targets connection_revoke: expected [['1']] to deeply equal []` (before it, the schedule and `enter_job` probes were masked by the deleted grant row) |
| M17 | `revokeConnection` finishes before the provider revoke | import-unlink-finish | 1 red | T11 order: `expected ['unlinked'] to deeply equal ['unlinking']` |
| M18 | N34 re-read deadline 120 s raised to 100 000 s (web rebuilt) | e2e keepalive N34 | 1 red | `expect(reads).toBeLessThanOrEqual(24)`: received 26 |

## Findings

1. **M9 is an equivalent mutant, not a weak test.** `app.has_role` (0043) already returns false for a seat-locked caller (`THEN NOT app.seat_locked(...)`), so the explicit `seat_locked` term in `unlink_connection` is belt and braces: the locked-owner case is refused `not_found` by the role check first. The locked-owner test stays as the pin for the outcome; no test can tell the two terms apart. seceng may want to know the term is redundant.
2. **A first draft of T16 was vacuous.** It ran the UPDATE as `poly_owner`, which sees no connection row under forced RLS, so the UPDATE changed zero rows and "allowed" cases passed with no trigger at all. It now runs as the superuser under `session_replication_role = replica` (an ENABLE ALWAYS trigger still fires) and asserts the row count on the allowed moves. The first M-run of M8/M9 also found my mutation anchored on the mint's `step_up_fresh` term, not the unlink's; the table above is the corrected run.
3. **M16/M16b are a redundant pair**: either term alone excludes the tombstone; only dropping both is observable, and the T8 tombstone test now asserts `job_targets` empty for both jobs so that case is red.
4. **The order of the worker job** (revoke at the provider, then finish, one transaction) is pinned at the database by T11 (three tests: order, throw leaves `unlinking`, crash before commit re-runs once with two revoke calls and one `connection.unlinked`) and fails under M17. The provider seam is `vi.mock` of `adapterFor` in `./ingest.ts`.
5. **Not mutation-checked:** the keepalive-source exemption (its planted-copy case is red inside the test).
