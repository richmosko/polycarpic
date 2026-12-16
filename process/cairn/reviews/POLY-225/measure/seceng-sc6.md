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
