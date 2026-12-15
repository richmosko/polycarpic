# POLY-223 build review (architect) on `bf842c44`

Against `ruling.md` with Addenda 1–3, the pins on POLY-223.md (§7 count, qa's seam, the DR9 texts) and `seceng-conditions.md` @ `f3fe7735`. The test results are qa's gate run; this review reads the code.

| Axis | Result | Evidence |
|---|---|---|
| Migration 0058: link table, keys, RLS, 6 policies, grants (incl. `poly_purge` A1.7) | pass | `0058:13–36` |
| `check_entry_original`: R and original checks, A1.5 same-transaction original, deferred count ≥ 2 | pass, with F1 | `0058:49–110` |
| 8 link-table triggers + `journal_chain_10_version`, all `ENABLE ALWAYS` | pass | `0058:118–131,312–313`; postcondition counts 9 |
| X2 widened (`refuse_posted_draft`) | pass: only the replaces term widened | `0058:139–160` against `0056:18–36` |
| Mover widened (`route_import_drafts`) | pass: steps 1, 3, 4 unchanged; `v_originals` sorted; combine text as pinned | `0058:166–212` |
| Chain writer v2 | pass: only E1 `'2'`, the originals block (uuid order, A1.1) and the constant 2 differ from `0042` | `0058:216–294` |
| Version guard and CHECK `IN (1, 2)` | pass | `0058:39–40,299–313` |
| `verify.sql` | pass: per-row version for E1, originals block only at 2, known set {1,2}, A1.2 uncovered-link finding with `entity_id = $1` | diff against `verify-v1.sql` |
| `verify-v1.sql`, `fields-v1.json`, `vectors.json` unchanged | pass | `git diff 8f5c3ea8 bf842c44` empty |
| Embedded copies in `verify_chain`, `recheck_export` | pass: both byte-equal to `verify.sql` | marker-to-marker compare |
| `combineImportEntries` | pass: A1.4 explicit entity filter before the reversed check; balance with 0 lines; reversals, then R, then the link rows, then one move, then lines in D9 order; custodial body line refused by `accountFacts` (SC10) | `packages/ledger/src/import-combine.ts` |
| Route and log | pass: 201 body `{ reversals, entry }`; log keys `entity_id`, `draft_count`, `entry_count` only | `…/journal-entries/combine/+server.ts` |
| Trail walk (A3.2) | pass: `UNION` over `(head, id, depth)`, `DISTINCT ON (head, id)` least depth, parents = replaces ∪ link rows, `replacedBy` includes the combining entry | `manual-reads.ts` `entryTrails` |
| DR9 (A2.2–A2.4, pinned texts) | pass: `@59` tags, migration count filter, both disagree texts, unreadable count → `unread 4`, `k of K (migrations: N)` | `restore-lib.sh:330–334,366–376,431` |
| DR12 (§6, A1.3) | pass: file picked by the link table; unreadable pick → FAIL; PASS names the file | `restore-lib.sh:437–450` |
| Merge of main (POLY-63) | pass: the conflicted lists (`changes.mjs` tenancy tests, `db-areas.test.ts` tenancy, `LedgerInputCode`, `index.test.ts` exports, `posting/index.ts` exports) are each the union of both sides, nothing dropped or added; DESIGN files are ux-designer's | set compare of each list at `e1887e15`, `d1d36c35`, `bf842c44` |

## Findings

- **F1 (minor, no change asked).** `check_entry_original` tests "is a reversal" before "is not an import entry", for both R and the original, and "replaced by another entry" before "not reversed in this transaction". seam.md §5 lists the opposite order (C2/C3, C9/C10, C12/C13). Every text is the pinned text. Each fixture trips one condition, so the gate is green either way. A row that trips both (a reversal is not `import`) reads the reversal text, which is the more specific one. I accept it as built; qa re-states the order in seam.md if it wants the file to match.

## Verdict

**Pass.** No blocking finding. ARCH 1.61.0 carries the ruling (same commit).
