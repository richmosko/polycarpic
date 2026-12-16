# POLY-225 search measurement (architect, 2026-12-16)

Scratch `postgres:17.10` container on the Mac Mini (Colima), the lead's slot, nothing else running. `setup.sql` builds the three tables with the
project's RLS shape (FORCE, `poly_app` policy `entity_id = any(((SELECT app.visible_entities()))::uuid[])`, definer owned by a NOLOGIN role) and
loads 10 entities of 60,000 bank rows each (ten years at 6,000 a year, one posted entry per row, two lines per entry, a 3,000-payee vocabulary);
the caller holds seats in 3. `q.sh` runs a query 7 times as `poly_app` with `EXPLAIN (ANALYZE, BUFFERS)` and prints the median execution time
and the scan nodes. Server execution time only; no network, no decoration.

Persona 1 for scale (`generatePersonaRows`): 650 bank rows in 12 months, 4,532 in ten years. The heavy case here is 180,000 rows visible to
one caller, 40 times Persona 1's ten years.

| # | Case | Median | Scan |
|---|---|---|---|
| — | `proleakproof` of `ts_match_vq`, `textlike`, `texticlike`, `tsvector_eq` | all false | `uuid_eq` true |
| A | payee, `to_tsvector` on the fly, no index, 3 of 10 entities | 130 ms | entity btree |
| B | same, GIN expression index present, as `poly_app` | 130 ms | GIN **not used** |
| B' | same query as superuser (no RLS) | 2.6 ms | GIN used |
| C | payee, stored generated tsvector, no GIN | 46 ms | seq scan, all 600k |
| D | payee, `ILIKE` word prefix | 108 ms | seq scan |
| E | posted set (payee + entry description on the fly + line memo stored) | 290–345 ms | seq scans |
| F | posted set, everything on the fly | 640 ms | seq scans |
| G | posted set, all three stored | 178–234 ms | seq scans, 600k/600k/1.2M |
| H | G with only the caller's 180k rows in the instance | 71–105 ms | seq scans |
| I | F with only the caller's 180k rows | 406–436 ms | seq scans |
| J | not posted yet (status `unposted`), stored, no partial index | 7.6 ms | seq scan |
| K | same with `(entity_id, posted_date) WHERE status = 'unposted'` | 0.5 ms | partial index |
| L | Journal ID `journal_number = 212` | 0.2 ms | `(entity_id, journal_number)` |

Plan filter order (J): `status = 'unposted'`, then the RLS qual, then `payee_search @@ q`: the match runs only on rows the policy passed.

DDL on the 600k / 1.2M-row tables: `ADD COLUMN … GENERATED ALWAYS AS (to_tsvector('simple', …)) STORED` took 0.9 s (raw_transaction),
1.7 s (journal_line), 0.9 s (journal_entry); `CREATE INDEX … USING gin` 0.6 s.

Container removed by name after the run.
