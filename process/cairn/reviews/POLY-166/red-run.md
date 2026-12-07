# POLY-166 — red runs (qa-engineer)

## Before the build (migrations through 0042)

| File | Result | Red for | Passes before the build (guards) |
|---|---|---|---|
| `tests/db/per-entity-lock.test.ts` | 39 failed, 7 passed; 13 s (14 s wall, container included) | T1 14 tables read by each locked role; T2/T3 locked writes succeed; T5/T6 Person open; T7 `step_up_required` before the lock, readers return rows; T9/T22 functions absent; T11/R8 `second_step_required` reads the column; T14 job writes after the reset and stays scheduled; T16/T18/T20/T21 locked rows returned; R7 Person visible | T4 (exempt Person), T7's two enrolled cases, T8 (counts), T10, T15 (verifier, purge), T19 |
| `tests/db/locked-routes.test.ts` | 5 failed, 1 passed; 6 s | T12 a locked-only user is still redirected; T13 and the enrolled case 500 (42883, `my_locked_count` absent, web already calls it); T17 Person not hidden | T12 pending reset (303/403) |
| `tests/db/pgtap/04_tenancy.sql` | 2 not ok (29, 30) | the three new functions absent | |
| web and tenancy unit tests (@ fe28cf1b) | 4 failed | `locals.lockedCount`, layout `locked`, `provisionPerson` on a hidden Person | |

T10, T11 and T22 carry their own planted fault (a `USING (true)` policy, a thirteenth reader, a grant) and assert it is found.
