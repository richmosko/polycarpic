# POLY-110 pin amendments (Addendum G3): pin -> was -> now

Each row adds objects from G3's list and nothing else. "Confirmed" means the test ran green on backend's build.

| Pin (file: test) | Was | Now (added only) | Confirmed |
|---|---|---|---|
| second-step-gates: N1 poly_app EXECUTE set | the listed functions | + `begin_export(uuid)`, `complete_export(uuid,text,bigint)`, `recheck_export(uuid,bigint,text)` | pending |
| offers: each new definer has its owner... | `member_role` EXECUTE: poly_govern | `member_role` EXECUTE: poly_govern,poly_verify (`seat_locked` is not in that test's list; its pin is elsewhere) | pending |
| role-raise-refusal: AD(c) "exactly one policy lets poly_govern read membership" | one read policy, `membership_govern_own_read`, qual `(user_id = app.current_user_id())` | two, ordered by policyname: `membership_govern_export_owners` (SELECT, PERMISSIVE, {poly_govern}, qual contains `(role = 'owner'::text)`, `app.export_begun`, `pg_current_xact_id_if_assigned()`, `membership.entity_id`, `app.current_user_id()`) and the unchanged own-read (Addendum H3); column-privilege case and AD6 unchanged | pending |
| role-raise-refusal: AD(a) | two cases (own row with marker; none without), unchanged and kept | + four (H2.1 owners of the begun entity, no viewer/manager rows; H2.2 other entity F reads nothing; H2.3 another transaction's export_begun row widens nothing; H2.4 a row begun by another user widens nothing). Note: the built column is `app.export_begun.for_entity`. Red first on the as-built `USING (role = 'owner')`: H2.2, H2.3, H2.4 | pending |

## G3 pins amended from the full tests/db run on 8eaa711e (backend's 0044), each adds listed objects only
| Pin | Was | Now |
|---|---|---|
| custodial-tables: "three ENABLE ALWAYS guards" | 3 triggers | + `custodial_account_95_write_seq_{del,ins,upd}`, all A |
| ledger-append-only: catalog pins (journal_entry, journal_line) | 3 rows of triggers with a DELETE/UPDATE/TRUNCATE bit | + 2 rows: AFTER STATEMENT DELETE and UPDATE, ENABLE ALWAYS, SECURITY DEFINER (`bump_write_seq`) |
| ledger-chain-grants: journal_chain privileges | no column ACLs | exactly poly_govern SELECT on entity_id, journal_number, entry_hash, alg_version (RV4) |
| ledger-chain-grants: policies | six | + `journal_chain_govern_select` (SELECT, poly_govern) |
| ledger-chain-grants: triggers | 3 | + `journal_chain_95_write_seq_{del,ins,upd}` on `app.bump_write_seq`, A |
| ledger-chain-grants: poly_verify owns | verify_chain, verify_targets | + `recheck_export(uuid,bigint,text)` |
| ledger-numbering: poly_journal trigger functions | none named for the sequence | `bump_write_seq` on exactly the 14 exported tables (42 triggers), `create_write_seq` on entity |
| posting-schema: draft, draft_line, rule triggers | pinned lists | + the three `_95_write_seq_*` on each |
| posting-schema: poly_journal policies / grants | no entity_write_seq | + `entity_write_seq_journal_select`, `_update`; SELECT, UPDATE(seq) |

## HELD for seceng (not on G3's list; I changed nothing for them)
1. `app.tx_identity`: `poly_verify` SELECT (grant) appears in ledger-chain-grants (poly_verify snapshot) and pgTAP 07_identity_marker (R1 ACL). Backend: "poly_verify reads tx_identity".
2. `app.entity_write_seq`: `poly_journal` INSERT (grant) and `entity_write_seq_journal_insert` (policy): the create_write_seq trigger function inserts the row. G3 lists SELECT and UPDATE(seq) only. posting-schema stays red on exactly this line.
3. `app.begin_export` reads `transaction_isolation` (pgTAP 12 no-function-reads-another-setting pin, "reads transaction_isolation").
4. pgTAP waiting for was -> now approval, each shown with the received value: 04_tenancy (BEFORE TRUNCATE count 36 -> 38; `seat_locked` EXECUTE adds poly_verify), 11_poly_app_grants and sign-in-controls-pins (poly_app EXECUTE adds begin_export, complete_export, recheck_export), 15_ledger_chain (triggers adds `journal_chain_95_write_seq_{ins,upd,del}`), second-step-reset snapshot (poly_govern: six RV4 columns, begin_export, complete_export, export_mail_actor, refuse_open_export EXECUTE, SELECT on entity_write_seq, DELETE INSERT SELECT on export_begun; poly_worker: export_mail_actor EXECUTE), all object types on G3's list.

## Addendum J (b00db5c5): the held items approved and amended
| Pin | Was | Now (J ref) |
|---|---|---|
| ledger-chain-grants: poly_verify snapshot | no app table | + `app.tx_identity [SELECT]` (J1; the policy's own-xid qual is already pinned in 07_identity_marker) |
| pgTAP 07_identity_marker R1 ACL | ten roles | eleven: + `poly_verify:SELECT` (J1) |
| posting-schema: poly_journal grants and policies | SELECT, UPDATE(seq); select and update policies | + INSERT and `entity_write_seq_journal_insert` (J2); new red tests in export-write-seq: seq = 5 refused 42501 by the policy, a second row 23505, positive control at seq 0 |
| pgTAP 12_sign_in_controls: no function reads another setting | none | exactly `app.begin_export(uuid)` reads `transaction_isolation` (J3) |
| pgTAP 04_tenancy | 36 BEFORE TRUNCATE triggers; `seat_locked` EXECUTE: poly_govern | 38; + poly_verify (J4) |
| pgTAP 11_poly_app_grants and sign-in-controls-pins | poly_app EXECUTE: thirteen groups | + `begin_export(uuid)`, `complete_export(uuid,text,bigint)`, `recheck_export(uuid,bigint,text)` (J4) |
| pgTAP 15_ledger_chain | five triggers | + `journal_chain_95_write_seq_{ins,upd,del}` (J4) |
| second-step-reset R9 snapshot | RULED grants | + EXPORT_GRANTS (helpers/grants.ts): 18 entries exactly as J4 lists them |
| new (J5) | none | export-write-seq: `create_write_seq`, `bump_write_seq`, `refuse_open_export` hold EXECUTE for their owner only (no poly_owner, no PUBLIC); to be shown red by granting EXECUTE to poly_owner in the gate pass |

## BR-1 (seceng 47c29def): concurrency limit 2 -> 1
| Pin | Was | Now |
|---|---|---|
| export-caps "the constants and the route" | EXPORT_LIMITS = {64 MiB, 120 s, 2} | {64 MiB, 120 s, 1}; the route still passes none |
| export-route "concurrent exports in one web process" | a third concurrent export is 429; a new one passes after one ends | a second concurrent export is 429 with nothing begun; a new one passes after the first ends |
| new (V1) ledger-chain-text | none | recheck_export's embedded copy equals verify-v1.sql byte for byte |

## Addendum 3 trigger count in the backup suite (found by CI run 48247826661, `backup` job)
| Pin | Was | Now |
|---|---|---|
| tests/infra/backup/drill.test.ts:84 COUNTS | "56 ledger triggers armed" | "100 ledger triggers armed" (LEDGER_TRIGGERS, Addendum 3) |
| tests/infra/backup/ledger-check.test.ts:60, 64, 70 | 56 triggers armed (title, base line, dump line) | 100 |
Swept: no other pin of 56 in tests/infra, tests/ci, infra/ or docs INFRA/ARCH/SECURITY. tests/db/drill-trigger-list.test.ts already pins 100 against the catalog.
