# POLY-223 planted faults (qa-engineer)

Each row: the fault planted, the test that must go red, the result on the plant and on the fix. A plant is a rolled-back or reverted change; none reaches the PR.
Results are filled at the gate run; "pending" means not yet run.

## Security conditions SC1–SC14 and the ruling's guards

| # | Fault planted | Test (file › case) | On the plant | On the fix |
|---|---|---|---|---|
| SC1 | chain_entry of 0058 writes `VALUES …, 1)` / drops a 0042 statement | combine-catalog › chain_entry VALUES 2, SC1 subsequence | pending | pending |
| SC2 | originals ordered by journal number (writer and verify.sql) | combine-import › SC2 deterministic; chain-vectors › out-of-order vectors; ledger-chain-text › ORDER BY original_id | pending | pending |
| SC3 | `journal_chain_10_version` disabled; a v1 row written after the cut-over | ledger-chain-v2 › SC3 as poly_journal, poly_owner, postgres, poly_app | pending | pending |
| SC4 | a link read without `entity_id = $1` | ledger-chain-text › SC4; ledger-chain-v2 › SC4 tamper | pending | pending |
| SC5 | 1,2,1 downgrade at row 3 | ledger-chain-v2 › SC5 | pending | pending |
| SC6 | export head alg_version still 1; link table not exported | combine-export; export-head; export-lists; manual-contract › recheck alg 1\|2 | pending | pending |
| SC7 | DR12 picker inverted | drill › pre-0058 PASS (verify-v1.sql); A1.3 look FAIL unknown_alg | CI (below) | CI (below) |
| SC8 | combine_entries given its own words / a viewer of B learns A | combine-routes › 422 byte-identical, SC8; combine.test › generic | pending | pending |
| SC9 | each of C1–C14 removed in turn from check_entry_original | combine-guards › C1…C14 each alone | pending | pending |
| SC10 | the concurrent race unserialised | combine-routes › concurrent 409 | pending | pending |
| SC11 | a second poly_journal definer that updates draft | correct-import-catalog › planted mover; combine-catalog › single UPDATE-draft definer | pending | pending |
| SC12 | the trail read without entity filter / with `payload` | combine-reads › static check | pending | pending |
| SC13 | 201 cap off by one | combine-routes › 200 OK, 201 → 422 | pending | pending |
| SC14 | log line with an extra key | combine-routes › log key set | pending | pending |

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
| plant | pending | pending |
| revert | pending | pending |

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
