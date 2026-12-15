# POLY-223: seceng build review @ `bf842c44`

Against `seceng-conditions.md` @ `f3fe7735` and the ruling with Addenda 1–3 (@ `8e9fb9bd`). Tree read at `bf842c44`. Plant evidence: qa's `planted-faults.md` at that sha; I read the tests' assertions, not just their titles. **Verdict: pass.** There are no blocking and no fix-before-merge findings, and no risk for the Principal. SC7's drill rows rest on the planned CI plant run (below).

## Conditions

| # | Met at | Test (red on its plant) |
|---|---|---|
| SC1 | `0058:216–294` writer: E1 `'2'` (`:252`), originals block (`:271–277`), insert `2` (`:290`); the rest of the body matches 0042 | `combine-migration` "plain, hand, 1→1, ungroup, combine all version 2"; `combine-catalog` SC1 (0042's lines in order) |
| SC2 | writer `ORDER BY o.original_id` (uuid) `0058:274`; `verify.sql` the same (uuid); mover `:193` | `combine-import` SC2 (plant: `DESC`); vectors-v2 with 2 and 3 originals inserted out of order |
| SC3 | guard `0058:299–313` (`IS DISTINCT FROM 2`, ENABLE ALWAYS); CHECK `IN (1, 2)` `:39–40`, column NOT NULL | `ledger-chain-v2` guard rows (poly_journal, poly_owner, superuser) and "CHECK refuses 3" |
| SC4 | `verify.sql` uncovered-link finding (the final `UNION ALL` in `findings`); every link read carries `o.entity_id = $1` | `ledger-chain-v2` link row on a v1 entry, on an absent entry, from another entity; `ledger-chain-text` SC4 filter |
| SC5 | `verify.sql` `unknown_alg` `NOT IN (1, 2)`; canonical by each row's own version (`ver` lateral); `downgrade` unchanged | `ledger-chain-v2` 1,2,1 → `downgrade` at 3 (plant: `WHERE false`), relabel 1/3, swap |
| SC6 | `lists.json` + `export.ts` orderBy; `schemas.ts` recheck `alg_version` 1 or 2 | `combine-export` (rebuild from file; not vacuous without link rows); `manual-contract` recheckBody |
| SC7 | `restore-lib.sh:438–447` picker by `to_regclass`; DR9 tags and record/schema check (Addendum 2) | `drill.test.ts` pre-0058 and A1.3 rows: **CI plant run, not yet read by me** |
| SC8 | `import-combine.ts` step 3: `e.entity_id = ${entityId}` in the SQL; not-found before reversed | `combine-routes` SC8 (manages A, views B) |
| SC9 | `check_entry_original` `0058:89–91` (an original written in this transaction is refused); every clause in seam order | `combine-guards` C1–C13, C8 with "R as its own original" |
| SC10 | bank lines copied from the originals, read under RLS + entity filter (`import-combine.ts` step 4, `out` build); body lines through `accountFacts` (custodial, OBE, other entity → not ok) | `combine-import` per-custodial-account balance; byte-for-byte bank lines; `combine-routes` bank-account/OBE/foreign-account line never 201 |
| SC11 | grants `0058:29,35–36`; `refuse_journal_row` tombstone exemption | `combine-purge` (order, FK, live refused) |
| SC12 | `manual-reads.ts` trail: link reads entity-filtered, DISTINCT ON (Addendum 3) | `combine-reads` viewer depth-2 no actor; 10-round cost guard; entity-filter row |
| SC13 | route `+server.ts` (cap, `limit('entry')`, 404 by `entityParams`); `checkRole` before any id read; matrix row at `9401314c` | `combine-routes` 404 identity, viewer 403 before ids, 429, 413, 400 |
| SC14 | route logs `entity_id`, `draft_count`, `entry_count` only | `combine-routes` log line, no `dropped` (plant: extra key) |

qa's plant for each row differs in places from the one I named (SC10: the reversal race; SC13: the cap). The plants I named are still covered by the tests above, each with its own `[red if: …]`. I did not re-run them.

## Read, no finding

- `check_entry_original`: EXECUTE is revoked from PUBLIC and from `poly_owner` (`0058:112,134`), the postcondition pins owner-only, and every read carries `entity_id = NEW.entity_id`.
- X2 (`0058:139–160`) matches 0056 except the `OR EXISTS` link clause, which is keyed by `OLD.entity_id`, `r.id` and `OLD.entry_id`.
- Mover (`0058:166–213`): step 2's link clause is entity-scoped, and so is the `v_originals` read. The role and seat checks still come before the UPDATE, and the UPDATE is scoped by `entity_id`, `entry_id = ANY (v_originals)` and `id`.
- The route reads the body before `limit('entry')`, as `/ungroup` does.

## Depends on

- **The badge and label wrapping fix and its pins:** no. They change layout only; no answer, read or role changes.
- **SC7's CI plant run:** yes. The pass for SC7 holds once the lead reports the plant run red on its plant and the revert green.

## SECURITY

1.55.0: C-24 (versions, combined entries, the verifier, DR9/DR12, exports, tests), the import-posting control (Combining imported entries, the widened move, logs, lives-at, tests), and the §4.2.1 row. No new risk entry.
