# POLY-212 planted faults (qa-engineer-212)

Run on the branch at 0395b141 plus qa's D1 fix, one plant at a time: the plant is applied to the working file, the named test runs alone, the
file is restored. Runner: a scratch script, not committed. "Red" means the named test failed on the plant and passed on the build.

| # | SC / test | Plant (file) | Test (file, filter) | Result |
|---|---|---|---|---|
| P01 | SC8, R2 | 30_shape: the `current_user <> 'poly_journal'` test dropped (0061) | guard, superuser UPDATE of parent_id | red |
| P02 | SC13, A2 | 30_shape: `OR NOT v_under` dropped (the walk) (0061) | guard, foreign id | red |
| P03 | G3 | 30_shape: the no-op `RETURN NEW` removed (0061) | guard, G3 (3 cases) | red |
| P04 | SC2, M1 | 30_shape: the UPDATE branch's M1 test made false (0061) | guard, M1 (3 cases) | red |
| P05 | M3 | 30_shape: the cycle walk's RAISE removed (0061) | guard, cycle | red |
| P06 | G2, P7 | 30_shape: the P7 RAISE made unreachable (0061) | guard, G2 (both plan faults) | red |
| P07 | SC5, P1 | 40_parent_lock: the system-and-root branch made false (0061) | guard, P1 | red |
| P08 | SC1, MF1 | policy USING regains `system_key IS NULL` (0061) | account-move, N1 (2 moves under a group root) | red |
| P09 | R2 | policy WITH CHECK loses the system and custodial filter (0061) | guard, WITH CHECK | red |
| P10 | SC6, R5 | definer: the read-committed check made false (0061) | account-move, R5 | red |
| P11 | SC14, R6 | definer: the locked-count compare alone (0061) | account-move, R6 | green: masked (see note 1) |
| P11c | SC14, R6 | the locked-count compare, the plan-count check and the UPDATE ROW_COUNT check together (0061) | account-move, R6 | red |
| P12 | SC10, L1 | plan: the 500 cap made false (0061) | account-move, L1 | red |
| P13 | SC10 | definer walk: the 500 cap alone (0061) | account-move, L1 | green: masked (see note 2) |
| P14 | N3 | definer: the expect compare dropped (0061) | account-move, N3 (2 cases) | red |
| P15 | SC3 | plan: the manager check made false (0061) | routes, 404 byte-equal | red |
| P16 | SC3, SC4 | plan: the target read without `entity_id = p_entity` (0061) | routes, 404 byte-equal | red |
| P17 | SC13 | definer: the closing `set_config('app.moved_account', '')` removed (0061) | guard, A2 | green: equivalent (see note 3) |
| P18 | SC9, A1 | audit: `moved_account_id` written as NULL (0061) | account-move, A1 | red |
| P19 | SC12, N5 | chart.ts: the number-key 23505 mapping removed | routes, N5 | red |
| P20 | SC12 | chart.ts: the 40P01/40001 to busy mapping removed | routes, busy (both codes) | red |
| P21 | D1 | chart.ts: the preview's name check made false | routes, 409 duplicate | red |
| P22 | T1 | chart.ts: `canMove` true for a viewer | routes, canMove | red |

SC8's twins (a planted UPDATE, DELETE, dynamic EXECUTE, an assigning trigger) and the membership predicate's self-check run inside
account-move-catalog on every run; they are not repeated here.

Notes.
1. SC14 has three layers: the level compare (step 6), the plan count against the locked total (step 8), and each UPDATE's ROW_COUNT (step 9).
   One layer dropped leaves the other two to raise the same 42501 and the same text, so R6 shows red only with all three dropped. No test isolates a layer.
2. The walk's cap and the plan's cap raise the same text, and the plan runs after the walk. The walk's own job, stopping before it locks a
   501st row, is not observable: row locks do not appear in pg_locks.
3. `set_config(..., true)` is transaction-local, so the setting is empty after the transaction with or without the closing reset. A2 reads
   it after the transaction, as the ruling words it.

Not planted: the race orders of R3 and R4, and SC7 (the posting against a move). account-move-race shows each order red-free on the build;
a plant there would mean reordering the definer's locks.

## 500-account move (L1, recorded, not a CI timing)

Five runs of the L1 500-account case on the Mac Mini. Load average was 3.42 before and 2.74 after; qa-engineer-206 was not holding the slot.
The runs took 356, 355, 354, 357 and 351 ms: median 355 ms, slowest 357 ms, against the 2-second mark.
