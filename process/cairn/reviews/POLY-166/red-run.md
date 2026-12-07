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

## Addendum 5, before AF1 is built

T11 red (12 bodies read `second_step_at`, 13 ruled). The equivalence test passes on the unchanged `has_role` and is red on each wrong
inline path planted on it:

| Planted | Red case |
|---|---|
| the path tests `IS NULL` | unenrolled (a shared seat reads true), reset |
| the path is always true | unenrolled, reset |
| the fallback skips the pending reset (`own_person_exempt` alone) | reset, own Person |
| `seat_locked` asks the reset before the stamp | enrolled with a reset row |

## Addendum 6, before it is built (AF1 and AF2 still in 0043)

`per-entity-lock`: 8 failed, 45 passed. AG-eq (four caller states, the invalid role, the job marker) and T10's set-form control:
`app.role_entities` does not exist (42883). T11: 13 bodies where 12 are ruled again. T-audit passes before the build, as it must
(AG3 gives AD1's rows); its mutants run on the build.

## Existing suites changed for the build (red on 3a776589, backend's run)

| Test | As was | Now |
|---|---|---|
| `pgtap/11_poly_app_grants.sql` | poly_app executes exactly the listed functions | the same exact list, plus `my_locked_count()`, `own_person_present()`, `seat_locked_self(uuid)` |
| `second-step-gates` (exempt read definers) | three STABLE, no-argument, non-writing booleans | the same, plus the one-argument `reset_pending(uuid)` as a fourth row (the red run was a quote in the title) |
| `entities-api` sign-in gate | a manager with no MFA gets 403 on every API route, nothing changes; enrolled, 200 | two cases. Pending reset: the same 403 on every route, nothing changes. No MFA method: let in (R8), the shared entity not listed, members 404, no membership row read and a `custodial_account` INSERT refused (42501) as poly_app; enrolled, all four succeed |
| `import-enter-job` (linker fixtures), `import-policies` wrong build 13 | enter_job and per-statement checks on the linker's membership and role | unchanged assertions; the linkers are enrolled, so a refusal is the seat or role under test and not the lock. The locked linker is T14 |
| `offers` "0032 over rows that exist" | the owner's four notices read the same through the replaced function | unchanged assertions; the seeded owner has `second_step_at` (R5: a locked owner reads none) |

### Found by the first whole-folder run of the gate (80a5de02: 9 tests and 1 suite red)

| Test | As was | Now |
|---|---|---|
| `custodial-api` gate case | a manager with no MFA gets 403 on POST and GET, no row; an enrolled manager gets 201 | two cases. Pending reset: the same 403s. No MFA method: POST 404, no row, GET the empty list a stranger gets with a row present; enrolled, reads it and gets 201 |
| `role-raise-refusal` T4 (owner) | an unenrolled owner steps down to manager; the other owner lowers them to viewer | the locked owner's step-down changes 0 rows (R2); enrolled they step down; unenrolled again, the other owner lowers them |
| `ledger-chain-backfill`, `posting-migration` | postings and CHECKs on a migrated ledger | unchanged assertions; the seeded owner has `second_step_at` |
| `second-step-gates` C10, V1 | `second_step_required()` true for a user who needs a method | read as `needs_a_method` of `my_second_step()` (the same predicate); the V1 viewer is also shown locked and not gated. The "false" cases (C1, V1) moved with them, since the gate would now answer false whatever the predicate said |
| `second-step-gates` V2 | three readers call `second_step_needed()` and none reads membership | two readers do; the gate's body is `reset_pending()` alone |
| `second-step-gates` catalog | one `own_person_exempt` | both forms, same body checks |

One consequence for the record: with two owners, a locked owner cannot step down and the other cannot lower them (the governance gate
allows only one's own row) until the locked one sets up MFA again.

## Mutants on the final migration (5d66452e): 30 planted, 30 killed

Each is a copy of the migrations with one rule undone (`POLY_DB_MIGRATIONS`); the tree is never edited. The route mutant also built
the web app with the planted route, then rebuilt without it. With `has_role`'s arm removed, T2's two membership writes go red by
raising `entity not available` in place of changing 0 rows. T10, T11 and T22 plant their own fault inside the test.

| Planted | Red | Failing cases |
|---|---|---|
| `has_role` without the lock arm (R2) | T2, T1, T3, T14 | 13 |
| viewer rank not locked (seceng 1) | T1 | 1 |
| `visible_entities` without the lock (R3) | T1 | 1 |
| `seat_locked` ignores a pending reset | T6 | 1 |
| `seat_locked` ignores the own-Person exemption | T4, T5 | 2 |
| a Person with a second member stays exempt | T5 | 1 |
| `issue_invitation` without the lock | T7 | 2 |
| `issue_offer` without the lock | T7 | 2 |
| `withdraw_invitation` without both checks | T7 | 2 |
| `entity_invitations` without the lock | T7 | 1 |
| `my_notices` without the lock | T7 | 1 |
| `my_offers` without the lock | T18 | 1 |
| the count includes unlocked seats | T9 | 1 |
| the count includes purged entities | T9 | 1 |
| the count has no exact-call check | T9 | 4 |
| `own_person_present` always false | T17, R7 | 2 |
| the gate still holds a locked-only user | R8 | 1 |
| the gate holds nobody | T12, R8 | 2 |
| `job_targets` lists a locked linker | T14 | 1 |
| the owner count skips a locked owner | T8 | 1 |
| the verifier's policy reads the lock | T15 | 1 |
| own membership rows not locked (R4) | T16 | 1 |
| `notification_select` without the term | T20 | 1 |
| `notification_update` without the term (caught by the policy-text assertion only) | T20 | 1 |
| `my_offer_by_token` without the lock | T21 | 1 |
| redirect gone and R2, R3 reverted (AC4) | T12, T13, T17 | 4 |
| `role_entities` without the lock | AG-eq, T-audit | 3 |
| `audit_event_select` actor arm without the term | T20 | 1 |
| `audit_event_select` without the owner arm | T-audit | 1 |
| a planted `entities/[id]` route answering from a definer that skips the lock (seceng 11) | T13 | 1 |

The Addendum 5 table above is superseded with AF1 by Addendum 6.
