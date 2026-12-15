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
