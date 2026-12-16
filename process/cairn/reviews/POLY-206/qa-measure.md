# POLY-206 §3.6 — the GL reads on 100,000 lines (qa-206, 2026-12-16)

Bench: tests/db/bench/gl-measure.bench.ts (not CI). Tree: 66cc13158 plus the bench fixes in this commit.
Seed: one bare-template Trust; 40,000 `manual` entries and 100,000 lines over the 1,095 days to today, all through the real triggers (69 s to seed). Petty cash takes 40,000 lines, the largest register.
Method: each read as the manager in its own withSession, as the routes call it. One warm-up, then 5 timed calls. Then EXPLAIN (ANALYZE, BUFFERS) of every statement the read sends, in the caller's own transaction.
Machine: 10 cores. `uptime` load averages were 5.69 / 4.12 / 3.64 before and 3.89 / 3.89 / 3.59 after (other teammates working), so under one per core.
Guard (the lead's): each read within 150 ms.

| Read | p50 ms | slowest ms | Guard | Statements' execution time (EXPLAIN ANALYZE) |
|---|---|---|---|---|
| chartTree (today) | 149 | 154 | **miss** | 66.6 + 50.5 (two manager-side checks of the existing chart read, each a full pass over journal_line) + 47.0 (chartBalances: seq scan of 100k lines joined to 40k entries) + 2.3 + under 1 |
| accountRegister (Petty cash, page 1, size 25) | 168 | 175 | **miss** | 121.2 (rows: the `ent`/`kept` CTEs over 40k entries, the anti-joins scan CTE `ent` with no index, the sort spills 2.9 MB to disk) + 62.5 (count: the same CTEs a second time) + 14.2 (balance) |
| journalEntries, last 365 days, date_desc | 46 | 48 | pass | 44.5 (seq scan of journal_entry, top-N heapsort) |
| journalEntries, last 365 days, amount_desc | 46 | 47 | pass | 46.8 (the same) |

## Cause: the plan, not the load

- The five calls of each read spread by only 5 to 7 ms, and the load stayed under one per core. The database time in the plans makes up most of each figure, and EXPLAIN ANALYZE timing adds its own overhead to those numbers.
- **chartTree:** chartBalances itself costs 47 ms. The rest is two checks the chart read already ran before POLY-206 (66.6 and 50.5 ms). Each reads every journal line of the entity, and they run for a manager only (the bench reads as a manager). A viewer's chart was not measured. An index on journal_entry(date) changes none of these: every one reads every line.
- **accountRegister:** the miss is the register's own SQL. `registerEntries` runs twice, once for the rows and once for the count. Its NOT EXISTS joins read the CTE `ent` with no index, 40,000 rows per probe. The window sort spills to disk. The index migration proposed in inventory §3.6 (journal_entry by entity and date) addresses none of this.
- **journalEntries:** 46 to 48 ms, well inside the guard. The index migration was proposed for this read, and it is not needed.
- `allTotal` (the lead's note): the list is about 100 ms under the guard, so it was not added to this measurement.

## For the lead

Two reads miss the 150 ms guard, and the index migration would fix neither of them. The fixes would be in the reads themselves. For the register: compute the count in the same query as the rows (`count(*) OVER ()`, or one pass over the CTE), and probe reversals with a hash join instead of NOT EXISTS over the CTE. For the chart: whether the manager-side checks that predate this loop should share the one aggregate pass. Both are builder's choices. A re-measure needs this bench and one slot.

## Re-measure on ac2a16d2b (one-pass register, allTotal, link), 2026-12-16

Same bench and seed (69 s). Only the register and the list were run. `uptime` load averages were 4.84 / 4.49 / 3.93 before and 3.53 / 4.18 / 3.86 after, on 10 cores.
The three gl-* files on the same tree: 113/113 green.

| Read | Before (8fd3878fd…66cc13158) p50 / slowest | Now (ac2a16d2b) p50 / slowest | Guard | Statements now (EXPLAIN ANALYZE) |
|---|---|---|---|---|
| accountRegister (Petty cash, page 1) | 168 / 175 | **330 / 340** | **miss, worse** | one statement, 382.1 ms in total: **JIT 270.6 ms** (optimization 141, emission 120), execution about 111 ms; plus 0.3 ms of checks |
| journalEntries date_desc | 46 / 48 | 52 / 53 | pass | list 50.0 (JIT 17.1) + allTotal count **4.1** (seq scan of journal_entry, 40k) |
| journalEntries amount_desc | 46 / 47 | 52 / 53 | pass | list 71.8 (JIT 31.3) + allTotal count **3.9** |

**Cause: the plan's row estimate, not the load.** The one-pass statement has the same work as before: the sorts still spill 2.9 MB, and execution is about 111 ms, against 121 + 62 for the two statements before. But the planner estimates 800 million rows out of the `kept` CTE (Merge Left Join against `pair`, estimated 8 million, actual 0). Its total cost is 4.8 × 10^8, past `jit_inline_above_cost` and `jit_optimize_above_cost` (500,000 each). So every call pays 270 ms to compile 97 functions. Before, the two statements cost 2.4 × 10^5 and 1.9 × 10^5: JIT compiled them, but did not optimise or inline, and took 16 and 9 ms.
Fix options (backend's): make the estimate sane, for example by building `pair` so the planner sees it as small (an EXISTS or a semi-join instead of an outer join over the CTE); or `SET LOCAL jit = off` inside the read's transaction. Either should bring the register to about 110 ms (unmeasured). The run-to-run spread was 10 ms, and the load was under one per core.
allTotal costs about 4 ms per list read (one seq scan of 40,000 entries). The list's 6 ms rise is that count plus JIT noise.

## Register, form A (window over the pair key) — backend-lead-206, 2026-12-16

Tree 9ce5d2448, the same bench (tests/db/bench/gl-measure.bench.ts), one run in the lead's slot. `uptime` load 2.93 / 3.52 / 3.66 before and
3.02 / 3.45 / 3.62 after, on 10 cores; no other container was up.

| Read | p50 ms | slowest ms | Guard |
|---|---|---|---|
| accountRegister (Petty cash, page 1, size 25) | 98 | 99 | pass |
| chartTree (today) | 142 | 144 | pass (not changed here; the lead's ruling keeps it as is) |
| journalEntries, last 365 days, date_desc | 48 | 50 | pass |

Plan of the register's main statement: execution 117 ms under EXPLAIN ANALYZE (instrumented); no JIT line, so the 800M-row estimate is gone.
Its main cost is two window sorts over the account's 40,000 entries (the pair key, then the running balance), each spilling about 3 MB to
disk (external merge). Forms B (index lookups) and C (jit off) were prepared and not run: form A passes on its first run.
