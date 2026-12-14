# POLY-222 build review (architect): verdict on `359605f3`

Read against the ruling, Addendum 1, the notes on §3.1, §3.5, §7 and V1 form (b), and seceng's conditions. The full `tests/db` run was green at `652350e6`. qa's final e2e, web-unit and `tests/layers` run on `359605f3` is still in progress, and this verdict depends on it.

**Verdict: the build matches the ruling. No blocking finding.**

| Axis | Result | Evidence |
|---|---|---|
| §2.1 key | partial unique index, name kept; drizzle `uniqueIndex(...).where`; postcondition reads `pg_get_indexdef` | `0057:12–13`, `schema/ledger.ts`, `ungroup-catalog` |
| §2.2 X5 narrowed | steps 1–2 byte for byte as `0056:54–61`; no `UPDATE`; postcondition pins it | `0057:22–37`, `:110–112` |
| §2.3 mover | session, successor of this txn, manager and unlocked seat, distinct 1–200 list with NULL refused, entity-scoped UPDATE, count equal; EXECUTE poly_app only (ACL postcondition) | `0057:42–78`, `:95–99`; `ungroup-route-drafts` (22 cases, T2 `ALL IMMEDIATE`) |
| §2.5 existing rows | no statement writes a row; the index build reads only | `0057:6–7`; statement list read |
| §3.1 pairing | bijection per key at scale 4 (the §3.1 note), null memo pairs nothing, rows sorted by id inside | `pair.ts`; `pair.test.ts` |
| §3.3 correction | the server reads E's drafts as the caller and routes all of them; `/correct` body unchanged | `import-correct.ts` |
| §3.4 ungroup | step order as ruled; partition and zero-sum 422 `ungroup_groups` before any write; 409 `ungroup_unmatched`; bank lines copied from E's paired lines; one manager line −sum | `import-ungroup.ts`; `ungroup-import`, `ungroup-routes` |
| §3.5 sibling read | `replacedBy` built in the trail's one query, empty on a reversal, no actor | `manual-reads.ts`; `ungroup-reads` |
| §4 / A1.1–A1.2 | `ungroupable`, `bankLine`; one extra read only for short entries, `base` kept and ids bound; focused entry kept whole | `list.ts`; `ungroup-cut` |
| §5 route | strict body, `limit('entry')`, `import_check` mapping, the two codes, `group` field, log `journal.import_ungrouped` | `ungroup/+server.ts`, `journal.ts`, `schemas.ts`, `log.schema.json` |
| V1 form (b) | a grouped original's line has count and total, no name; a one-row original keeps its payee | `ImportPopover.svelte:66–71`; `ungroup.spec.ts` |
| Counts | migrations 58; `poly_journal` definers 28; `poly_app` EXECUTE 35; `ERROR_CODES` 57; registry 42; `LEDGER_TRIGGERS` 138 | read from `359605f3` |
| §7 note pins | `definers.json`, `gate-check.sql` ×2, `ledger-chain-grants`, `second-step-gates`, pgTAP 07 and 11, `permission-matrix`, `layers.json` | diff `main...359605f3` |
| Traps 1–16 | each has a named test (memo pairing, bijection, X5, mover checks, the key, body bank fields, verify, partition, IMMEDIATE, re-ungroup, viewer, transfer, cut, codes) | `tests/db/ungroup-*.test.ts`, `manual-contract.test.ts` |
| ARCH | 1.60.0: §3.2 replacement key and draft move; §4.2a ungroup bullet and the Posted fields | this commit |

## Advisories

1. `tests/db/ungroup-cut.test.ts` changed after the green full run (`652350e6..359605f3`, seceng §9's control). It runs once at the tip before finish; the full suite need not run again.
2. `import-ungroup.ts` has its own `units()` amount parser beside `pair.ts`'s `unitsOf()`. They agree on every journal-scale decimal. One shared helper would leave a single parser to keep right (a follow-up, not this loop).
3. The Posted read can add one query of at most 398 rows when an entry is cut (A1.2, unmeasured). Watch it in the suite-time delta; there is no threshold.
4. `ungroup_unmatched` is reachable only by a race (a deploy that changes `cleanBankText` between read and post). The tests reach it with a planted line memo (`ungroup-routes.test.ts:107`) and a swapped cleaner (`ungroup-import.test.ts:132`). The page maps it to `#refused-generic` (A1.3).

**Delta read, `359605f3..96c522b1`:** test-only. It changes `apps/web/tests/e2e/ungroup-fixtures.ts` (one fixture, `wrap`) and `ungroup.spec.ts` (one 390 px wrap pin: no sideways overflow in the popover, and the signed amount and the four toast Journal IDs each on one line). No product file, count or ruled behaviour changes, so the verdict stands on `96c522b1`. Advisory 1 is open until qa runs `ungroup-cut.test.ts` at the tip.
