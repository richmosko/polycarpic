---
id: POLY-223
title: Combine posted entries
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-222]
assignee: null
labels: [ledger, import]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/234
created: 2026-12-14
updated: 2026-12-15
---

A manager combines two or more entries already posted from bank transactions into one entry holding all their bank transactions. Nothing returns to For review; no bank line's amount, account or memo changes; the combined entry balances. Split out of POLY-222 by the Principal on 2026-12-14 ("two loops"): split ships first with no hash-chain change, and combine carries the first chain version change by itself. Sources: `process/cairn/reviews/POLY-222/inventory.md` §3 and §7 (architect, about $95, unmeasured) and `seceng-preconditions.md` (P11 to P13, the chain version).

Needs a chained many-to-one link, so a new chain version: the verifier's known set, a v2 canonical form, the export fingerprint and backups all change, and v2 covers every new row from the cut-over on (P11). POLY-189 item 5 (the downgrade check) rides with it. POLY-71's manual match waits on it.

## Acceptance criteria

- [x] A manager combines two or more posted imported entries of the same date into one entry holding all their bank transactions, in one step. — tests/db/combine-import.test.ts, tests/db/combine-routes.test.ts, apps/web/tests/e2e/combine.spec.ts
- [x] Every original is reversed, every bank transaction is tied to exactly one live entry, and none is left on a reversed entry or returned to For review. — tests/db/combine-import.test.ts, tests/db/combine-routes.test.ts, tests/db/combine-guards.test.ts
- [x] No bank line's amount, account or memo changes; each account's reconciled balance is the same before and after. — tests/db/combine-import.test.ts, tests/db/combine-routes.test.ts
- [x] The combined entry's trail shows every entry it came from, and each original shows what replaced it. — tests/db/combine-reads.test.ts, apps/web/tests/e2e/combine.spec.ts
- [x] The new chain version covers every new row from the cut-over on; a chain mixing versions verifies; a row claiming the old version after the cut-over is refused. — tests/db/ledger-chain-v2.test.ts, tests/db/ledger-chain-text.test.ts, tests/db/combine-migration.test.ts
- [x] The verifier, the export fingerprint and a restore from backup are shown working on a chain that holds both versions. — verifier and export: tests/db/ledger-chain-v2.test.ts, tests/db/combine-export.test.ts; restore: tests/infra/backup/drill.test.ts (mixed-chain row), CI runs 49485343472 (green on b575a0fb) and 49488332160 (SC7 plant)
- [x] The screens are designed first (ux-designer), with phone-width and refusal states; seceng rules the chain change before the build. — docs/DESIGN/styled-screens/combine-entries.html @ 23b4feae and f737dba7 (22 states, phone width and refusals) and seceng-conditions.md @ f3fe7735, all ancestors of the first build commit 5dbbdeff

## Comments

### @team-lead — 2026-12-14

From the Principal's POLY-222 walk, 2026-12-14: (1) a grouping whose bank transactions add up to $0.00 is blocked in POLY-222; today's route is to ungroup to Suspense and combine later, so combine must accept that case. (2) Asked: could a new entry in the Ungroup dialog take added or removed lines, like the hand-entry form? Today each new entry takes one category and is divided afterwards with Correct entry (POLY-222 D4). Decide here whether the regroup dialogs get the line editor.

### @team-lead — 2026-12-14

Feature started. Branch: `feature/poly-223-combine-posted-entries`. Tier: Full (architect, seceng), confirmed by the Principal 2026-12-14. Runs beside POLY-63 under the Principal's self-merge grant for POLY-M2.

### @team-lead — 2026-12-14

The lead's picks on the open points, once, for the ruling. Sources: `process/cairn/reviews/POLY-223/inventory.md` §4 @ fae3dc70 (O1 to O10) and `design-open-points.md` @ 23b4feae (D1 to D12). Taken under the Principal's grant for POLY-M2; each follows its owner's recommendation.

- O1: A. The combined entry's `replaces_entry_id` is NULL and every original is in the link table.
- O2: A. The v2 canonical form is the v1 fields, then the originals count, then each original id ascending, then the lines.
- O3 and D1: B. Combine uses Correct entry's line editor, pre-filled with the originals' lines netted per category. Ungroup stays as built.
- O4: A. One `verify.sql` for both versions; DR12 picks the frozen `verify-v1.sql` when the restored instance has no link table, and prints which it used.
- O5: C. A row claiming the old version after the cut-over is refused by an insert guard and a CHECK, and the verifier reports a downgrade.
- O6 and D2: A. The manager ticks entries on Posted and presses "Combine into 1 entry"; the server re-checks.
- O7: A. A new log event `journal.import_combined`.
- O8 and D6: a $0.00 combine is accepted, with no manager line (the Principal, 2026-12-14).
- O9 and D8: the cap is 200 bank transactions.
- O10: combining a combined entry and ungrouping one are allowed; one round trip is tested for a chain that verifies.
- D3: the name is "Combine" (badge "Combined"), as drawn. The designer marks this as the Principal's; the lead takes it and reports it, and it is a change of words only if reversed.
- D4, D9, D10, D11, D12: as drawn.

O1, O2 and O5 are the chain's security design: they stand unless seceng's conditions on the pushed ruling say otherwise.

Not decided here, for the architect's ruling with seceng: D5 (whether the exact-match rule of Ungroup applies to Combine) and D7 (whether a matched transfer can be combined).

### @architect — 2026-12-14

Ruling §7 count correction (no behaviour change): the link table has 6 policies, as §2.1 and A1.7 list them: poly_app SELECT, poly_app INSERT, poly_journal SELECT, poly_verify SELECT, poly_purge SELECT, poly_purge DELETE. The '7' in §7 is a miscount. No poly_govern policy: the export reads the link table as poly_app under RLS, and poly_govern reads only journal_chain's head columns (0044:191).

### @architect — 2026-12-14

Pins review of seam.md and vectors-v2.json @ d5b42a58: all confirmed, and the frozen ruling does not change.
(1) ImportCombined.draftCount is confirmed. It is a ledger return field used only for the log; the route's 201 body stays { reversals, entry }.
(2) The CHECK name journal_entry_original_not_self is confirmed.
(3) The 14 texts C1–C14 and their order are confirmed. C6, C8 and C14 are the three the ruling names, and they match it. None reaches a screen: the route answers a database refusal with a code (409 import_check or the generic error), never its text. So D11's table is not affected and the designer has nothing to check.
Vectors: I recomputed all 6 with my own encoder: E1 '2', E2–E12, E13 the line count, E14 the originals count, then the original ids sorted as lowercase text, then L1–L10 in line_no order, hashed as sha256(prev ‖ canonical). Each canonical and entry_hash matches. The seed matches ENCODING. The 'equal' pair is byte-equal. The 2-original vector inserts …00a before …009, so it fails if the sort is missing (SC2). The mixed row's prev_hash is v1 vector 3's entry_hash.

### @architect — 2026-12-14

Addendum 2 DR9 texts, pinned exactly (no behaviour change). Placeholders are in <>. Everything else is literal and printed through the existing res and part assembly in restore-lib.sh.
- PASS: `PASS DR9 <inst>: <e> entities, <entries> entries, <lines> lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, <k> of <K> ledger triggers armed (migrations: <N>); newest entry <newest><m>`. Before 0058 K is 138; from 0058 on it is 147.
- A required trigger missing: the existing L4 part, unchanged: `L4 a ledger trigger is missing or not ENABLE ALWAYS: <table>.<trigger> (mode <mode>)`, with <table> lacking the public. prefix and <trigger> printed without its @59 tag. Example: `journal_chain.journal_chain_10_version (mode absent)`.
- Record and schema disagree (A2.3): an L4 part, in backend-lead-223's words adopted verbatim: `L4 the migration record (<N>) and the schema disagree (journal_entry_original present)` when N < 59, or `… (journal_entry_original absent)` when N >= 59.
- Migration count or table check unreadable: unread 4, which gives the existing part `L4 could not be read` in place of every L4 part. The line is then `FAIL DR9 <inst>: L4 could not be read; newest entry <newest>`, with <newest> as L5 computes it, and other sub-checks' parts joined with '; ' in L0–L5 order as today. It is not an early return. A FAIL line otherwise keeps today's form: `FAIL DR9 <inst>: <parts joined by '; '>; newest entry <newest>`.

### @architect — 2026-12-14

Re-pin map check, planted-faults.md § 'Old pins moved by 0058' @ 741bb79d. All rows are confirmed but one, which is position-dependent.
- per-entity-lock 16 → 17 is right: the link table's poly_app SELECT policy uses visible_entities (§2.1).
- ledger-chain-v2 'a v2 row relabelled 1' depends on where the row sits, because verify.sql reports the lowest-ranked finding at a link. If an earlier link is version 2, the relabelled row is `downgrade` (rank 5 < 7). If it is the first v2 link after v1 rows, nothing before it is higher, so it is `hash_mismatch` (SC5's row). Pin both: relabel the first v2 link → hash_mismatch at it; relabel a later v2 link → downgrade at it.
- Also check: any pin that lists poly_purge's grants gains SELECT and DELETE on the link table (A1.7).

### @team-lead — 2026-12-14

The Principal confirmed on 2026-12-15: the line editor sits in Combine (O3/D1, "that works") and the name "Combine" stands for now (D3, "That's fine for now"). Decisions recorded in process/DECISIONS.md.

### @team-lead — 2026-12-14

PR opened: https://github.com/richmosko/polycarpic/pull/234. qa verdict, both build reviews and the design check are in; SC7 and criterion 6's restore half wait on CI.

### @team-lead — 2026-12-15

Validate passed (qa verdict pass at 959c516b; architect and seceng build reviews pass, SC1 to SC14 closed; design check final); merging via PR #234. Closing. The head-match gate names one non-docs change since qa's green tip: ci.yml's backup cap, 20 to 25 minutes (51f52afe).
