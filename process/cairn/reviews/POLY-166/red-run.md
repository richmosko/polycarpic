# POLY-166 — red runs (qa-engineer)

## Before the build (migrations through 0042)

| File | Result | Red for | Passes before the build (guards) |
|---|---|---|---|
| `tests/db/per-entity-lock.test.ts` | 39 failed, 7 passed; 13 s (14 s wall, container included) | T1 14 tables read by each locked role; T2/T3 locked writes succeed; T5/T6 Person open; T7 `step_up_required` before the lock, readers return rows; T9/T22 functions absent; T11/R8 `second_step_required` reads the column; T14 job writes after the reset and stays scheduled; T16/T18/T20/T21 locked rows returned; R7 Person visible | T4 (exempt Person), T7's two enrolled cases, T8 (counts), T10, T15 (verifier, purge), T19 |
| `tests/db/locked-routes.test.ts` | 5 failed, 1 passed; 6 s | T12 a locked-only user is still redirected; T13 and the enrolled case 500 (42883, `my_locked_count` absent, web already calls it); T17 Person not hidden | T12 pending reset (303/403) |
| `tests/db/pgtap/04_tenancy.sql` | 2 not ok (29, 30) | the three new functions absent | |
| web and tenancy unit tests (@ fe28cf1b) | 4 failed | `locals.lockedCount`, layout `locked`, `provisionPerson` on a hidden Person | |

T10, T11 and T22 carry their own planted fault (a `USING (true)` policy, a thirteenth reader, a grant) and assert it is found.

## Addendum 4, before its fix (@ ebc58beb)

`locked-routes` and `per-entity-lock`: 2 failed, 51 passed. T23 (set-up page answers an error for a reset user with no Person) and
the R7 case (`provisionPerson: the Person is not visible after insert`). The unit file: 1 of 6 red, the same throw.

## Existing suites changed for the build (red on 3a776589, backend's run)

| Test | As was | Now |
|---|---|---|
| `pgtap/11_poly_app_grants.sql` | poly_app executes exactly the listed functions | the same exact list, plus `my_locked_count()`, `own_person_present()`, `seat_locked_self(uuid)` |
| `second-step-gates` (exempt read definers) | three STABLE, no-argument, non-writing booleans | the same, plus the one-argument `reset_pending(uuid)` as a fourth row (the red run was a quote in the title) |
| `entities-api` sign-in gate | a manager with no MFA gets 403 on every API route, nothing changes; enrolled, 200 | two cases. Pending reset: the same 403 on every route, nothing changes. No MFA method: let in (R8), the shared entity not listed, members 404, no membership row read and a `custodial_account` INSERT refused (42501) as poly_app; enrolled, all four succeed |
| `import-enter-job` (linker fixtures), `import-policies` wrong build 13 | enter_job and per-statement checks on the linker's membership and role | unchanged assertions; the linkers are enrolled, so a refusal is the seat or role under test and not the lock. The locked linker is T14 |
| `offers` "0032 over rows that exist" | the owner's four notices read the same through the replaced function | unchanged assertions; the seeded owner has `second_step_at` (R5: a locked owner reads none) |
