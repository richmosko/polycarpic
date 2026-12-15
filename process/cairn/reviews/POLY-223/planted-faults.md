# POLY-223 planted faults (qa-engineer)

Each row: the fault planted, the test that must go red, the result on the plant and on the fix. A plant is a rolled-back or reverted change; none reaches the PR.
Plants run at a4403504 by temp/plants.py, one file filtered to the case, then `git checkout`; "green" is the full battery on the same sha. A3.3's 10-round chain: red at 6dd9f339's trail read (3068 rows for 29 ancestors), green at a4403504.

## Security conditions SC1–SC14 and the ruling's guards

| # | Fault planted | Test (file › case) | On the plant | On the fix |
|---|---|---|---|---|
| SC1 | one v1 field line (`v_entry.source_ref,`) dropped from 0058's writer | combine-catalog › SC1 (0042's writer lines in order) | red (1 of 4 in the filter) | green at a4403504 (full battery) |
| SC2 | the writer's originals ordered `DESC` | combine-import › SC2 deterministic | red | green at a4403504 (full battery) |
| SC3 | chain_version_guard admits `IN (1, 2)` | ledger-chain-v2 › the guard refuses alg_version 1 as poly_journal, poly_owner, the superuser | red | green at a4403504 (full battery) |
| SC4 | the link read without `o.entity_id = $1` (verify.sql and both embeds) | ledger-chain-text › SC4 | red | green at a4403504 (full battery) |
| SC5 | the downgrade finding made `WHERE false` (both embeds) | ledger-chain-v2 › SC5 1,2,1 at 3; a v2 row relabelled 1 after v2 rows | red (2) | green at a4403504 (full battery) |
| SC6 | recheckBody `alg_version: z.literal(1)` | manual-contract › recheckBody alg_version 1 and 2 | red | green at a4403504 (full battery) |
| SC7 | the @59 filter and the record/schema check dropped in restore-lib.sh (P1, P2) | tests/infra/backup/drill.test.ts › the 4 rows below | red in CI run 49488332160 (00c149f2): exactly the 4 predicted, 4 of 198 | green in CI run 49485343472 (b575a0fb), backup 10 of 10 files |
| SC8 | the originals read without the path entity filter | combine-routes › SC8 (manages A, views B) | red | green at a4403504 (full battery) |
| SC9 | C8 (A1.5, original written in this transaction) removed | combine-guards › C8 | red | green at a4403504 (full battery) |
| SC10 | the reversal-key race not mapped to 409 | combine-routes › two concurrent combines | red | green at a4403504 (full battery) |
| SC11 | a second poly_journal definer that updates draft (built into the case, rolled back) | correct-import-catalog › the planted fault | red inside the case; the case green | green at a4403504 (full battery) |
| SC12 | the trail's link read without the entity filter (manual-reads.ts) | combine-reads › every read of journal_entry_original filters entity_id | red | green at a4403504 (full battery) |
| SC13 | the drafts cap moved to 201 | combine-routes › 200 drafts combine; 201 are 422 | red | green at a4403504 (full battery) |
| SC14 | an extra key in the log line | combine-routes › a combine logs journal.import_combined | red | green at a4403504 (full battery) |

## Addendum 2 (DR9) and SC7: one CI run on a plant commit, then its revert (lead's pick, 2026-12-14)

The plant commit changes `infra/backup/restore-lib.sh` only:
- **P1, the @59 filter dropped:** in `ledger_check`, `*@*) [ "${t##*@}" -le "$migs" ] || continue; t=${t%@*} ;;` becomes `*@*) t=${t%@*} ;;`, so every tagged trigger is required at any count.
- **P2, the record/schema check dropped:** the two `part 4 "L4 the migration record …"` lines are deleted.

Predicted on the plant (tests/infra/backup/drill.test.ts), each red read for its own text:

| Row | Red under | Why |
|---|---|---|
| SC7/A2.5 pre-0058 restore: PASS DR9 138 of 138 (migrations: 58), DR12 (verify-v1.sql) | P1 | 9 tagged triggers required of a 58 copy → FAIL DR9 on both |
| SC7/A1.3/A2.6 pre-0058 look with v2 rows: DR9 PASS 138 of 138 | P1 | same, on dump |
| A2.3 link table dropped at 59: "(journal_entry_original absent)" | P2 | the text is gone (DR9 still FAILs on the missing triggers, so the case is read for the text) |
| A2.3 record 58 with the table: "(journal_entry_original present)" | P2 | DR9 PASSes: 138 required, all armed |

Every other drill row stays green on the plant: the happy run (147 of 147, migrations: 59), the mixed chain, journal_chain_10_version dropped, the count unreadable, verify.sql missing, and every row before POLY-223. tests/db/drill-trigger-list stays green (it reads the list, not the filter).

| Run | sha | Result |
|---|---|---|
| plant | 00c149f2 | run 49488332160: 4 of 198 red, the 4 predicted; every other row green. The job then hit its 20-minute cap just after vitest's summary (cancelled), so the counts are vitest's own |
| revert | 438055b9 (tree = b575a0fb) | b575a0fb green in run 49485343472, every job; backup 18.2 min against its 20-minute cap |

## Old pins moved by 0058, each to its ruling line (commits 3cc90966, 26018e4b, 5e0bf5ed)

| Pin (file › case) | Was → is | Ruling line |
|---|---|---|
| correct-import-catalog › poly_journal definers | 28 → 29 (+ check_entry_original) | §7 row 2 |
| drill-trigger-list, feed-catalog › LEDGER_TRIGGERS | 138 → 147, 9 tagged @59 | §7 row 5; A2.2 |
| export-lists, export-write-seq › exported tables / pairs | 16 → 17 / 48 → 51 | §7 row 6 |
| manual-contract › ERROR_CODES | 57 → 58 | §7 row 7 |
| openapi-contract › registry | 42 → 43 | §7 row 8 |
| feed-catalog › definers.json | 140 → 141 | §7 row 9 |
| pgtap/02 › poly_app insert columns on the link table | + 3 | §2.1 (poly_app INSERT) |
| feed-catalog › the journal's last tag | 0057 → 0058 | §7 row 1 |
| pgtap/04 › BEFORE TRUNCATE triggers | 46 → 47 | §2.2 (_91_no_truncate) |
| pgtap/11, sign-in-controls-pins › poly_app table and column grants | + SELECT, INSERT on the link table | §2.1 |
| pgtap/15, ledger-chain-grants › journal_chain triggers | + journal_chain_10_version | §2.5 |
| ledger-chain-grants › poly_verify grants | + SELECT on the link table | §2.1 |
| ledger-chain-grants, ledger-chain › chain rows planted by hand | alg_version 1 → 2 | §2.5 (the guard refuses anything but 2) |
| ledger-numbering › bump_write_seq tables; check_entry_original's table | 16 → 17 tables, 48 → 51; + journal_entry_original | §2.2 (write-seq triggers; _15_check, _49_count) |
| posting-schema › poly_journal policies and grants | + SELECT policy and grant on the link table | §2.1 |
| per-entity-lock › tables with a visible_entities policy | 16 → 17 | §2.1 (poly_app SELECT policy) |
| ledger-append-only › TRUNCATE with the referencing tables named | + journal_entry_original | §2.1 (its FKs to journal_entry) |
| ledger-chain-backfill › backfilled rows; the next posting | version 1; then version 2 | §2.8; §2.5 |
| ungroup-catalog › the mover's UPDATE | entry_id = ANY (v_originals) admitted | §2.4 |
| ledger-chain › head().algVersion | 1 → 2 | §2.5 |
| ledger-chain-verify › relabel fault | 2 → 3 (2 is known now) | §2.6 (known set 1, 2) |
| export-head › head alg_version | 1 → 2 | §2.5; SC6 |
| ledger-chain-v2 › a v2 row relabelled 1 | hash_mismatch → downgrade | §2.6 (downgrade reachable, rank 5 < 7) |

A first plant run (49481581101 on 639f463a) is void as proof: the backup stack recorded no migration rows, so the happy run read "migrations: 0" and the A2.3 rows were red on that as well as on the plant. Fixed in b575a0fb (stack.ts writes each file's row as drizzle's migrator does).
