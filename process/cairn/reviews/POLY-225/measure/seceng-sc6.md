# POLY-225 SC6 re-measure (seceng, 2026-12-16)

Scratch `postgres:17.10` (`poly225-seceng`), the lead's slot, nothing beside it, removed by name after. Scripts in `sc6/` (`all.sh` runs
everything). Schema: 0062's columns, the indexes as built on the four tables read, forced RLS as built. The caller holds one seat with 5,000 bank
rows; four foreign entities share F rows; rows are interleaved by date. Own share of bank rows 2 / 8 / 30 / 90 %, and foreign F and 2F at each.
Statements: `posted_a.sql` = the build's `searchPosted` (array as a value the planner sees); `posted_c.sql` = (c), one lookup per entity
(unnest, LATERAL by `entity_id = eid`, OFFSET 0); `balance.sql` = the dashboard's per-account balance read (`dashboard.ts:176`). Each with
`enable_seqscan` on and off (b). 7 runs, median server execution ms; "foreign read" = Rows Removed by Filter on the four tables' scan nodes.

| Share | Foreign | (a) built | (b) seqscan off | (c) | (c)+(b) | balance | balance, (b) |
|---|---|---|---|---|---|---|---|
| 2 % | 245,000 | 21.1, seq, 255k | 201.1, no seq | 33.9, seq, 499k | 202.9 | 21.3, seq, 244k | 91.7 |
| ~1 % | 490,000 | 36.0, seq, 495k | 203.6, no seq | 89.8, seq, 984k | 202.2 | 36.7, seq, 488k | 102.0 |
| 8 % | 57,500 | 12.6, seq | 187.5 | 15.4, seq | 185.6 | 12.1, seq | 100.4 |
| ~4 % | 115,000 | 14.7, seq | 180.7 | 22.2, seq | 171.4 | 15.0, seq | 95.1 |
| 30 % | 11,667 | 6.7, seq | 153.8 | 6.4, seq | 156.5 | 7.3, seq | 89.1 |
| ~18 % | 23,334 | 8.6, seq | 154.8 | 8.5, seq | 157.3 | 8.1, seq | 89.2 |
| 90 % | 556 | 4.1, seq | 160.8 | 4.5, seq | 151.8 | 5.4, seq | 88.8 |
| ~82 % | 1,112 | 4.9, seq | 152.9 | 4.7, seq | 151.5 | 5.4, seq | 88.5 |

Read: (a) chooses a sequential scan at every share measured here (in S4 it chose the entity indexes at 0.75 %), so its time follows foreign
rows: about 0.06 ms per 1,000 foreign bank rows at 2 %. (c) does not stop it (the planner scans whole tables inside the lateral too) and is
slower at small shares. (b) is the only variant whose time does not follow foreign rows (201 vs 204 ms, 188 vs 181, 154 vs 155): it costs
a floor of about 150–200 ms at 5,000 own rows, against 4–36 ms; at a heavy caller it is unmeasured. The dashboard balance read shows the same
effect (21 → 37 ms as foreign rows double): instance volume is visible to any member through the dashboard today, independent of search.

Caveat: qa-225 ran an e2e suite on this machine until about 21:37Z, which may have overlapped this run, so the absolute times may be noisy. The conclusions rest on plan facts: which plans scan whole tables, and the foreign rows read, which double as foreign rows double in (a) and (c). They also rest on the relative cost of (b): each case ran its variants back to back, 7 times each, with min close to median.

## JIT and random_page_cost (second run, nothing beside it)

`sc6/all2.sh` → `sc6/out2.txt` (5 runs each, median ms; "foreign read" = Rows Removed by Filter). (b) seqscan off; (b1) + jit off;
(b2) random_page_cost 1.1; (b3) all three.

| Own / foreign | (a) | (b) | (b1) | (b2) | (b3) | balance (a) | balance (b1) |
|---|---|---|---|---|---|---|---|
| 5k / 245k (2 %) | 21.4, seq, 255k | 161.4 | 14.2, no seq, 15k | 16.2 | 16.2 | 22.8, seq | 13.0 |
| 5k / 490k | 34.5, seq, 495k | 233.4 | 38.7, no seq, 15k | 32.3 | 35.5 | 34.9, seq | 13.4 |
| 5k / 57.5k (8 %) | 10.7, seq | 202.7 | 9.2 | 11.3, seq | 10.4 | 10.9, seq | 9.0 |
| 5k / 115k | 14.9, seq | 159.0 | 11.9 | 12.2 | 12.0 | 15.0, seq | 11.2 |
| 5k / 11.7k (30 %) | 7.3, seq | 199.5 | 6.9 | 7.1, seq | 7.4 | 6.8, seq | 6.5 |
| 5k / 556 (90 %) | 4.3, seq | 196.8 | 4.6 | 6.0 | 5.9 | 5.5, seq | 5.9 |
| 180k / 180k (heavy) | 267.2, seq, 1.61M | 479.1 | 267.6, no seq, 718k | 451.2 | 450.5 | 262.4, seq | 269.3 |
| 180k / 360k | 323.9, seq, 1.25M | 516.2 | 299.9, no seq, 897k | 476.1 | 429.2 | 312.7, seq | 290.6 |
| 4.5k / 2k (small) | 4.6, seq | 149.7 | 4.6 | 5.7, seq | 6.0 | 5.3, seq | 5.5 |
| 4.5k / 4k | 5.2, seq | 151.2 | 5.0 | 5.4, seq | 5.6 | 5.5, seq | 5.6 |

Read: (b)'s extra 150–200 ms is JIT. The seqscan penalty puts the plan cost above the JIT thresholds, and (b1), which differs from (b)
only by jit off, gives the cost back. (b1) has no Seq Scan in any case, so its plan does not depend on statistics. Its time is equal to or
under (a) everywhere but 5k / 490k (38.7 against 34.5). (b2) keeps Seq Scans at 8 %, 30 % and the small instance, so it depends on
statistics; at the heavy caller it is 70 % slower. Rejected, and (b3) adds nothing to (b1).
(b1) does not close the timing channel. At 2 % its time still grows from 14 to 39 ms as foreign rows double, although the foreign rows it
evaluates stay at about 15k: the bitmap heap scans read every heap page that holds an own row, and with daily feeds interleaving the
entities that is almost every page. At the heavy caller a node still evaluates foreign rows (718k → 897k); which node is unread
(`sc6/run3.sh` saves the whole plan). The balance read under (b1) is flat at 2 % (13.0 / 13.4) and still grows at the heavy caller.

## Final run: the missing arrays, and how rows are loaded

`sc6/all4.sh` → `sc6/out4.txt`; schema `sc6/schema3.sql`, which loads rows fully mixed (random order) or in 30-day batches per entity
(`batch30`). `posted_a2.sql` = the build plus `entity_id = ANY($ids)` on `draft d`, the final `journal_entry j` and `rv`, which the build
reads under the policy alone (`sc6/plan-heavy-b1.txt`: `j` read all 538k entries through `reverses_entry_id_key`; every Seq Scan in (a) is on
`draft`). (b1) = enable_seqscan off and jit off, transaction-local. Median ms; foreign read = Rows Removed by Filter beyond the caller's own.

| Load / own / foreign | (a) built | (a2) | (a2)+(b1) | balance | balance (b1) |
|---|---|---|---|---|---|
| mixed 5k / 245k → 490k | 20.1 → 33.8, seq, foreign read | 12.7 → 26.5, own only | 12.5 → 14.6, own only | 21.8 → 35.4, seq | 12.0 → 13.2 |
| batch30 5k / 245k → 490k | 16.4 → 26.1, seq | 6.4 → 5.6 | 7.3 → 5.5 | 29.1 → 32.3, seq | 7.9 → 8.5 |
| mixed 5k / 11.7k → 23.3k | 6.5 → 8.4, seq | 5.7 → 6.2 | 5.7 → 6.0 | 6.7 → 8.0, seq | 6.5 → 7.4 |
| batch30 180k / 180k → 360k | 250 → 269, seq | 247 (seq) → 234 | 221 → 204, own only | 279 → 260, seq | 272 → 244 |
| mixed 180k / 180k → 360k | 258 → 461 | 245 (seq) → 473 | 240 → 473 | 260 → 515 | 276 → 497 |
| batch30 4.5k / 2k → 4k | 4.4 → 5.0, seq | 4.2 → 4.7, seq | 4.3 → 4.5 | 5.2 → 5.5, seq | 5.5 → 5.6 |

(a2)+(b1) has no Seq Scan in any case, and every row it rejects is the caller's own. (a2) alone falls back to Seq Scans at a 50 % share
and on the small instance. The mixed heavy 2F row is memory-bound: shared hits fell to about 4k, and every variant, the balance read included,
doubled. It is not a plan effect. What is left in (a2)+(b1) is page sharing. With rows fully mixed, a 5k-row caller's time rose by
about 2 ms as foreign bank rows went from 245k to 490k. In 30-day batches it did not rise.
