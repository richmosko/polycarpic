# POLY-166 — hot path (ruling §6), measured by qa-engineer at b6d765a1

**Result: (a) is over the 1.25× threshold. (b) and (c) are within it.**

One Postgres container on the Mac, lid open, no sleep during the runs, no other container. Enrolled sole owner, `poly_app` through
`app.enter_session`. Seven runs after two warm-ups, median, three rounds alternating 0042 and 0043, each on a fresh database.
Milliseconds, client side; "server" is `EXPLAIN (ANALYZE, TIMING OFF)` execution time of the same read.

| | 0042 (rounds 1, 2, 3) | 0043 (rounds 1, 2, 3) | Ratio of the middle values |
|---|---|---|---|
| (a) 10,000 `audit_event` rows | 338.5, 359.3, 333.1 | 703.9, 700.6, 697.7 | **2.07** |
| (a) server | 318.8, 338.5, 315.8 | 687.7, 678.6, 681.0 | **2.14** |
| (b) one entry, 200 lines | 33.4, 36.9, 33.0 | 41.6, 40.6, 41.1 | 1.23 (rounds: 1.25, 1.10, 1.24) |
| (c) 10,000 `journal_line` rows | 10.4, 15.8, 10.8 | 10.9, 10.9, 10.6 | 1.01 |

## Where (a)'s time goes

One more round on 0043 with only the `seat_locked_self` term taken out of `audit_event_select` (AD1): **512.8 ms** (1.52× of 0042).
So per 10,000 rows, the lock inside `has_role` adds about 175 ms and the AD1 term about 190 ms: one `app.seat_locked` call per row
each, about 18 µs a call. Removing AD1's term alone would not bring (a) under the threshold.

(b) is close to the threshold: one round read 1.249.

## After Addendum 5 (AF1, AF2), at 42bf4ff1

**(a) is still over: 1.45×.** Same harness, same day, three rounds, lid open, no sleep.

| | 0042 (rounds 1, 2, 3) | 0043 (rounds 1, 2, 3) | Ratio of the middle values |
|---|---|---|---|
| (a) 10,000 `audit_event` rows | 330.4, 335.7, 329.4 | 479.1, 480.2, 476.1 | **1.45** |
| (a) server | 313.6, 314.5, 312.9 | 462.2, 464.3, 460.8 | **1.47** |
| (b) one entry, 200 lines | 33.1, 32.7, 32.9 | 40.6, 39.6, 39.5 | 1.20 |
| (c) 10,000 `journal_line` rows | 11.0, 13.4, 11.0 | 11.1, 11.1, 10.9 | 1.01 |

An owner row now makes no `seat_locked` call; what remains is the stamp sub-select inside `has_role`, about 15 µs a row.

## Candidates after f08d2a72 (planted on a copy of 0043; ratios to 0042, same day)

| Form | (a) | (b) | (c) |
|---|---|---|---|
| C1: the user row joined inside `has_role` | 1.47 | 1.19 | 1.0 |
| C2: `role_entities` in the policy, `has_role` as R2 | 0.045 | 1.17 | 1.0 |
| C2 keeping AF1 | 0.045 | 1.14 | 1.0 |

## As built, Addendum 6 (5d66452e): **within the threshold**

| | 0042 (rounds 1, 2, 3) | 0043 (rounds 1, 2, 3) | Ratio of the middle values |
|---|---|---|---|
| (a) 10,000 `audit_event` rows | 335.7, 352.6, 336.2 | 15.0, 13.9, 15.0 | **0.045** |
| (b) one entry, 200 lines | 34.9, 36.1, 34.0 | 42.3, 43.6, 42.6 | **1.22** |
| (c) 10,000 `journal_line` rows | 11.0, 14.1, 10.6 | 10.6, 13.2, 11.2 | **1.02** |

(b) has little room: round 3 alone reads 1.25. A caller's own actor rows on entities they do not own still call `seat_locked_self`
once per row (not measured).

The harness is throwaway (`temp/poly-166-bench/`, not tracked).
