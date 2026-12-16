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
