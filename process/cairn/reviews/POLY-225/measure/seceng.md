# POLY-225 seceng measurement (2026-12-16)

Scratch `postgres:17.10` (`poly225-seceng`) on the Mac Mini, the lead's slot, nothing else running; removed by name after. `seceng-setup.sql`
builds the architect's three tables with the stored generated columns of ruling §2, the RLS shape as built, the indexes as built (`raw_transaction_batch_idx`,
`journal_line_account_idx`, `(entity_id, journal_number)`, `(entity_id, id)`), and `app.refuse_raw_change` as in 0040. Rows are written
**interleaved by date across entities**, as daily feeds write them. `seceng-q.sh` runs `seceng-posted.sql` (the posted union, `co:*`) 15
times as `poly_app` under `EXPLAIN (ANALYZE, BUFFERS)`: server execution time only. Filter variants: policy only (ruling §3), or each
statement also `entity_id = ANY(<array literal>)` (the value known when planned, as an unnamed bound parameter is).

Observer: one seat, one entity of Persona 1's ten years (4,532 bank rows, 4,517 entries, 9,034 lines). Foreign: 10 entities x 60,000 bank rows.

| # | Case | Median (min–max) ms | Plan |
|---|---|---|---|
| S1 | observer, no foreign rows, policy only | 1.43 (1.39–1.46) | seq scans |
| S2 | observer, 600k foreign bank rows (2.4M rows over 3 tables), policy only | 141.6 (137.6–154.5) | seq scans of every row |
| S3 | S2 with `enable_seqscan = off` | 109.7 (106.2–114.4) | bitmap + nested loop; S1-sized data gave 100 ms, so no fix |
| S4 | S2 with the explicit array | 1.94 (1.91–2.45) | bitmap scans on the entity indexes |
| S5 | heavy caller, 4 seats, 184k of 604k bank rows, explicit array | 121.1 (118.2–146.3) | bitmap scans |
| S6 | S5, policy only | 156.7 (149.8–181.9) | seq scans |
| S7 | `raw_transaction` count as S4, `PREPARE` with `$1`, `force_generic_plan` / `force_custom_plan` | 1.94 / 0.51 | bitmap scan both |
| S8 | flip a raw row `unposted` → `posted` with the column present | **refused, 42501** | in the BEFORE UPDATE trigger, `NEW.payee_search` is NULL, `OLD.payee_search` is not |

Why S2: the policy's `(SELECT app.visible_entities())` is an InitPlan, unknown when planned, so the planner estimates the caller's share
blind and seq-scans once the table is large, whatever that share is (the observer held 0.75 % of the rows). Every foreign row is then read
and rejected by the policy: about 0.23 ms per 1,000 foreign bank rows with their entries and lines on this machine.
