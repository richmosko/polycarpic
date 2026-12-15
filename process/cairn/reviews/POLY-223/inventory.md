# POLY-223 inventory: combine posted entries against the tree (architect; not a ruling)

Tree at `a2c836a5` (migrations through 0057). Sources: POLY-222 `inventory.md` §3, §7; `seceng-preconditions.md` P10–P14, P19; `ruling.md` and its notes; POLY-189 item 5. Costs are against POLY-222's measured $80.08 (sub-issues a–f `actual.cost_usd`, estimated $146).

## 1. What POLY-222 built that combine reuses, and what is new

| Piece | File | Status for combine |
|---|---|---|
| Partial unique key on `replaces_entry_id` (import may have many) | `0057:12–13`; `packages/db/src/schema/ledger.ts` | **reused** as is |
| X5 narrowed: `repoint_import_drafts` checks M1/X5a only, moves nothing | `0057:20–40` | **reused** if R carries one `replaces_entry_id` (O1-B); **changes** (per-original check) if not (O1-A) |
| The mover `app.route_import_drafts(p_successor, p_drafts)` | `0057:45–80` | **changes**: step 2 reads one `v_original` from R's `replaces_entry_id`; step 5 matches `entry_id = v_original`. Combine moves drafts of *several* originals, so the read and the UPDATE take R's original set. Same signature, same pin (one `UPDATE public.draft` definer) |
| X2 in `refuse_posted_draft` | `0056:25–33` | **changes**: `r.replaces_entry_id = OLD.entry_id` becomes "R names OLD.entry_id in its chained original set" (seceng X2 row) |
| X3, X4 (`check_draft_entry_live`), X5a, M1, S1 | `0056:66–99`, `0055:580–592` | **reused** byte for byte, X3/X5a/M1 applied to every original |
| `check_import_entry` G3 (one date), L4 (bank lines = drafts' rows, multiset), "linked to no draft" | `0052:156–231` | **reused**: R holds the union of drafts and bank lines; one date makes the union pass |
| `pairBankLines` (bijection, memo in the key) | `packages/ledger/src/pair.ts` | **reused** per original, to pair each original's lines to its drafts before copying |
| `routeImportDrafts` | `packages/ledger/src/import-route.ts` | **reused** (one call per original, or one call with all drafts if O1-A) |
| `checkRole`, the original read, savepoint, `writeReversal`, `insertEntry`, `insertLines` | `import-correct.ts`, `import-ungroup.ts`, `entry-sql.ts` | **reused**; new `packages/ledger/src/import-combine.ts` |
| Line editor for an import entry's manager lines | `apps/web/src/lib/transactions/LineGrid.svelte`, `CorrectImportDialog.svelte`; `import-correct.ts` `checkBody` | **reused** if O3-B |
| `entryTrails` up-walk + `replacedBy` | `manual-reads.ts:247–270` | **changes**: walks one parent per entry; R has n. The walk joins the link table (O1) |
| `PostedRow` flags (`correctable`, `ungroupable`, `bankLine`) | `packages/posting/src/checks.ts:201–209`, `list.ts` | **new** flag `combinable` or none (selection decides; O6) |
| Route | new `apps/web/src/routes/api/v1/entities/[id]/journal-entries/combine/+server.ts` | **new**, entity level (no `entryId` in the path) |
| Posted multi-select | `PostedList.svelte` | **new**: none today |
| Dialog | new `CombineDialog.svelte` (+ `.css`, `combine.ts`) | **new** |
| Log | `journal.import_ungrouped` (`log.schema.json`) | **new** event `journal.import_combined` (or P17's one `journal.import_regrouped` with `regroup_kind`; O7) |
| The originals' link | none | **new** table and its triggers (§2) |
| Chain v2 | none | **new** (§2) |

## 2. The chain version change: every place that knows it

Found by `grep -rn` for `alg_version|algVersion|fields-v1|verify-v1|unknown_alg|downgrade` outside `docs/`, `process/`, migration snapshots, and the credential/AAD `alg_version` (a different column on `provider_connection` / `app.job_grant`, untouched).

"v2 covers every new row from the cut-over on" (P11) requires: after the migration the writer emits only 2; the verifier accepts {1,2}, computes each link's canonical by **its own** version, and reports `downgrade` for a 1 after a 2; every consumer that reads a head's version accepts 2; nothing rewrites a stored v1 row (P12).

| Place | Path:line | Knows | What v2 requires |
|---|---|---|---|
| Writer | `0042:370–445` `app.chain_entry()`: E1 literal `'1'` (`:405`), insert `alg_version` `1` (`:436`) | the version and v1 form | `CREATE OR REPLACE` in the new migration: E1 `'2'`, the originals block (O2), insert `2`. Deferred (`journal_entry_50_chain`), so it reads R's link rows at commit |
| Chain row CHECK | `0041:12` `alg_version >= 1`; drizzle `schema/ledger.ts:225` | lower bound only | optional tighten to `IN (1,2)` (O5). A v1 row after cut-over is refused by the writer constant and caught by `downgrade` |
| Verifier file | `packages/ledger/chain/verify-v1.sql:16–39` (E1 `'1'`), `:89` (`<> 1`), `:91` (`downgrade`) | v1 only | known set {1,2}; a v2 canonical branch reading the link table; `:91` becomes reachable (POLY-189 item 5). New name or same name: O4 |
| Embedded verifier | `0044:365–` `app.recheck_export` and `0042:141–` `app.verify_chain` embed the file between `-- BEGIN/END packages/ledger/chain/verify-v1.sql` | byte copy | both functions re-created in the new migration with the new file; `ledger-chain-text.test.ts:162–165` reads the markers (rename moves them) |
| Field list | `packages/ledger/chain/fields-v1.json` | v1 columns | unchanged (P12); new `fields-v2.json` or a v2 block (O4) |
| Spec | `packages/ledger/chain/ENCODING.md` (title, E1 text `1`, §Versions) | v1 | §v2 added; v1 text unchanged |
| Vectors | `packages/ledger/chain/vectors.json:2` `"alg_version": 1` | v1 | v1 file frozen; v2 vectors added (incl. a combine with 2+ originals and a plain entry with an empty set) |
| Reference encoder | `tests/db/helpers/chain-encoder.ts:1,16,30` (`algVersion = '1'`, reads `fields-v1.json`) | v1 | v2 branch, written from the spec, not from the trigger (P13) |
| Chain test helper | `tests/db/helpers/chain.ts:73` `algVersion: 1` | expected v1 | expected version per row: 2 for every row written after the migration |
| Trigger vs vectors | `tests/db/ledger-chain-text.test.ts:60` loads v1 vectors as rows and expects `chain_entry()` to store them, `algVersion: 1` | the trigger writes v1 | **breaks**: after cut-over the trigger writes v2, so v1 vectors can no longer be produced by the trigger. Split: v1 vectors judged by the verifier on chain rows planted in replica mode; v2 vectors produced by the trigger |
| Vector file test | `packages/ledger/src/chain-vectors.test.ts:10,17` | `fields-v1.json`, file `alg_version` | v2 file and its field list test |
| Verifier tests | `tests/db/ledger-chain-verify.test.ts:156–159` (relabel to 2 → `unknown_alg`) | 2 is unknown | relabel to **3**; new rows: clean 1→2 `ok`; 1,2,1 `downgrade` at 3 (plant: `:91` removed); link row added/removed/swapped, original id changed, v2 relabelled 1 → `hash_mismatch` (P13) |
| pgTAP | `tests/db/pgtap/15_ledger_chain.sql:5` (columns) | — | unchanged columns; the link table gets its own catalog rows |
| Head read | `packages/ledger/src/chain.ts:10–21` | `algVersion: number` | none |
| Export begin | `0044:207–248` `app.begin_export` returns the head's `alg_version` | any | none |
| Export writer | `packages/ledger/src/export.ts:6` (imports `fields-v1.json`), `:82–87` `emitColumns`, `:89–93` `orderBy` | v1 columns for two tables | the link table is picked up by `exportTables` (catalog, entity_id); needs an `orderBy` (R's number, then original) and a `lists.json` entry. Column emit order for chained tables unchanged |
| Export lists | `packages/ledger/export/lists.json:102–108` | table/column lists | + link table; `tests/db/export-lists.test.ts:51` "the 16 tables" → 17 |
| **Recheck body** | `apps/web/src/lib/api/schemas.ts:259` `alg_version: z.literal(1)` | **only 1** | **breaks**: every export taken after the cut-over has a v2 head, and its recheck is a 400. Becomes `z.union([z.literal(1), z.literal(2)])` (or int 1–2); `openapi.json` regenerated. Not in POLY-222's list |
| Export types / page | `export-types.ts:17,38`; `apps/web/src/lib/export/header.ts:5,40` (`number`), `Check.svelte:35`, `settings/export/+page.server.ts:36`, `+page.svelte:31` | any number | none; display only |
| Export mail | `apps/worker/src/jobs/mail.ts:66–73` | any number | none |
| Export tests pinning 1 | `tests/db/export-head.test.ts:26–32` (`toBe(1)`, reference encoder from the file's rows), `export-definers.test.ts:27–45`, `chart-export-recheck.test.ts:48–69`, `locked-routes.test.ts:155`, `apps/web/src/lib/export/download.test.ts:84–86`, `apps/web/tests/e2e/export.spec.ts:52,81` | head v1 | `export-head` must rebuild the head from the file through the v2 encoder, which needs the link rows **in the file**; the others read stored values (head becomes 2 on a fresh entity) and need their literal checked |
| Backup DR12 | `infra/backup/restore-lib.sh:413` `CHAIN_SQL=…/verify-v1.sql`; runs it as `postgres` on each restored instance | file path | **breaks on a pre-cut-over backup**: the new verifier names the link table; a dump taken before the migration has no such table, so `PREPARE` fails and DR12 reads "the chain could not be read". Every backup in retention after the deploy is pre-cut-over (O4) |
| DR9 triggers | `restore-lib.sh:273` `LEDGER_TRIGGERS`; `tests/db/drill-trigger-list.test.ts` | ENABLE ALWAYS triggers | + the link table's (append-only, no-truncate, refuse, chain guard, set check) |
| Drill tests | `tests/infra/backup/laptop.ts:64–66` (copies `verify-v1.sql`), `drill.test.ts:313` (renames it) | file name | follow O4's file name; add a pre-cut-over dump and a mixed chain, both `PASS DR12` (P13) |
| Gate check | `infra/postgres/gate-check.sql:80,83,118–119` | function owners/EXECUTE | none if signatures are kept; + any new definer |
| Recheck codes | `schemas.ts:268`, `export-types.ts:38` | `downgrade` listed | none |

Version is per row, not per entity: an entity's chain reads 1…1,2…2. The verifier's `alg_before` window already supports that.

## 3. Rows that already exist

- `CREATE OR REPLACE` of `chain_entry`, `verify_chain`, `recheck_export`, `route_import_drafts`, `refuse_posted_draft`: catalog only.
- The link table starts empty; no backfill (P12: no stored hash is rewritten, no v1 row gets a link row).
- A tightened `alg_version` CHECK (O5) **reads every `journal_chain` row** when added; it cannot fail (only 1 exists). `NOT VALID` + `VALIDATE` is not needed at this size.
- No other statement reads or writes an existing row. Staging holds no journal entries (POLY-219 §9), so a staging read proves the migration runs, not v1→v2 on data; the mixed-chain proof is the drill test and the db tests.

## 4. Open points

| # | Point | Options | Recommend | Whose |
|---|---|---|---|---|
| O1 | How R names its originals | (A) `replaces_entry_id` NULL, all originals in the link table; (B) `replaces_entry_id` = one original (the lowest journal number), every original (that one too) in the link table | **A**: one meaning per column ("one parent" vs "many parents"); no "which one" rule; X2/X5/mover read one set. B keeps the trail walk and M1 trigger unchanged but makes `replaces_entry_id` a half-truth. Cost: M1/X5a move to a trigger on the link insert | lead (seceng conditions) |
| O2 | v2 canonical form | (A) v1 fields, then E14 originals count, then each original id sorted ascending, then lines; (B) originals appended after the lines | **A** (header fields before lines; NULL-free count 0 for every non-combine entry) | lead (seceng conditions) |
| O3 | Combine dialog's lines (the Principal's question) | (A) one category line for the negated sum, pre-filled when every original has the same single category, else Suspense; none when the sum is $0.00; divide afterwards with Correct entry; (B) the Correct entry line editor (`LineGrid`, already built for imported entries) for R's manager lines, pre-filled with the originals' manager lines netted per account; (C) B in both Combine and Ungroup | **B for Combine**: the editor exists, the server check is `import-correct.ts`'s `checkBody` with 0 lines allowed when the bank sum is zero. **Ungroup stays as built** (one category per group): a per-group editor is a new dialog layout and a body change to a shipped route; file as a follow-up if wanted | **Principal** |
| O4 | Verifier file and old backups | (A) one file `verify.sql` (v1+v2) that reads the link table, and DR12 picks `verify-v1.sql` (kept frozen) when the restored instance has no link table; (B) one file that never names the link table directly (originals read through a catalog-guarded path): not possible in one static SELECT; (C) the drill migrates the restored copy first | **A**: the shell already reads the catalog per instance; a pre-cut-over instance can hold no v2 row, so v1-only is exact there. The choice is printed in the DR12 line | lead |
| O5 | Refusing an old-version row after the cut-over | (A) writer constant + verifier `downgrade` only; (B) also `CHECK (alg_version IN (1,2))`; (C) also a BEFORE INSERT guard on `journal_chain` refusing `alg_version <> 2` | **C** (the criterion says "refused", not "reported"); B is cheap and caught by the same test | lead |
| O6 | Which entries can be combined, and the UI entry point | (A) select two or more rows on Posted, Combine enabled when all are live `import`, same date, same entity; server re-checks (P14); (B) from one entry's popover, "Combine with…" picker | **A**, with the refusal states designed (different dates, a hand entry, one entry) | lead (designer draws) |
| O7 | Log event | (A) new `journal.import_combined` with `entry_count`, `draft_count`; (B) rename to one `journal.import_regrouped` + `regroup_kind` (P17) | **A**: `journal.import_ungrouped` shipped; renaming a shipped event changes the log schema twice | lead |
| O8 | Zero-sum combine | Must be accepted (Principal, 2026-12-14). With O3-B the manager lines may be empty when the bank sum is zero; R is then a transfer-shaped entry (`correctable: 'transfer'`), which the app could not make before | accept; R with no manager line when the sum is zero; test it | ruled by the Principal |
| O9 | Cap on originals | P16 asks for a ruled cap | `MAX_GROUP_ROWS` (200) drafts in R; originals ≤ 200 | lead |
| O10 | Combining a combined entry / ungrouping it | both just work (R is a live `import` entry with drafts) | allow; test one round trip (combine → ungroup → combine) for chain `ok` | lead |

O3, O6 and O8 touch the screens; sent to ux-designer-223.

## 5. Who builds what (sub-issue `paths`)

| Role | Paths |
|---|---|
| backend-lead | `packages/db/migrations/0058_combine_imported.sql`, `packages/db/migrations/meta/**`, `packages/db/src/schema/ledger.ts`, `packages/db/sql/definers.json`, `infra/postgres/gate-check.sql`, `packages/ledger/chain/{ENCODING.md,verify.sql or verify-v2.sql,fields-v2.json,vectors-v2.json}`, `packages/ledger/export/lists.json`, `packages/ledger/src/{import-combine,import-route,manual-reads,export,errors,index}.ts`, `packages/posting/src/{combine,list,checks,index}.ts`, `apps/web/src/routes/api/v1/entities/[id]/journal-entries/combine/+server.ts`, `apps/web/src/lib/api/{schemas,registry}.ts`, `apps/web/src/lib/server/journal.ts`, `apps/web/openapi/openapi.json`, `packages/config/log.schema.json`, `layers.json`, `infra/backup/restore-lib.sh` (CHAIN_SQL choice, LEDGER_TRIGGERS) |
| frontend-lead | `apps/web/src/lib/transactions/{CombineDialog.svelte,CombineDialog.css,combine.ts,PostedList.svelte,TransactionsView.svelte,LineGrid.svelte,requests.ts,refusals.ts,types.ts}`, `apps/web/src/lib/journal/ImportPopover.svelte` (trail: "Combined from"), `apps/web/tests/e2e/combine.spec.ts`, `apps/web/tests/e2e/expected-waits.json` |
| qa-engineer | `tests/db/**` (new `combine-*.test.ts`, `ledger-chain-v2*.test.ts`; pins in `ledger-chain-text`, `ledger-chain-verify`, `correct-import-catalog`, `export-*`, `drill-trigger-list`, `pgtap/02_rls_catalog.sql`, `pgtap/11_poly_app_grants.sql`, `helpers/chain*.ts`), `tests/infra/backup/{drill.test.ts,laptop.ts}`, `infra/ci/changes.mjs` (`DB_AREAS`), `packages/ledger/src/chain-vectors.test.ts`, web unit tests (`manual-contract`, `openapi-contract`, `download.test.ts`, new `combine.test.ts`), `apps/web/tests/e2e/export.spec.ts` |
| ux-designer | `docs/DESIGN/**` |
| architect / seceng | `process/cairn/reviews/POLY-223/**`, `docs/ARCH/**` / `docs/SECURITY/**`, `packages/tenancy/permission-matrix.json` (seceng); `docs/INFRA/**` DR12 text (devops, or the lead names who) |

v2 vectors are computed by qa's reference encoder (P13), so `vectors-v2.json` may sit with qa instead; the ruling names one owner.

## 6. Cost (unmeasured)

| Role | $ |
|---|---|
| architect | 22 |
| seceng | 20 |
| ux-designer | 12 |
| backend-lead | 24 |
| frontend-lead | 18 |
| qa-engineer | 30 |
| **Total** | **~$126** |

Rests on: POLY-222's measured $80.08 for a comparable regroup (route, dialog, mover change, one migration); plus the chain v2 work POLY-222 did not have (writer, verifier both versions, encoder, vectors, the trigger-vs-vector test split, export file rows, DR12 on old backups), which falls mostly on backend and qa; plus O3-B's editor reuse (small) and Posted multi-select (new). The POLY-222 inventory's $95 did not count the recheck body, the vector test split or the old-backup DR12 break (§2), each found here.
