# POLY-222 inventory: split and combine against the tree (architect; not a ruling)

Tree at `8e722880` + seceng's preconditions (`seceng-preconditions.md`, P1–P19; X/M/S are POLY-219's). Costs (unmeasured) are set against POLY-219's measured $111.16 (sub-issues a–f, `actual.cost_usd`).

## 1. How a grouped entry exists today (reachable)
Review → select rows → Group → Post: `confirm` → `post` (`packages/posting/src/write.ts:183–200`, `:158–179`). G1 needs ≥1 manager line (`checks.ts:339`); G3 one date (`:345`); G5 USD only (`:356`); ≤ `MAX_GROUP_ROWS` 200 (`:31`). One bank line per raw row: locked account, `r.currency`, amount, memo `cleanBankText(payee, 500)` (`write.ts:158–161`); the drafts are linked by one UPDATE (`:174`). Posted shows the rows under one Journal ID (`PostedList.svelte:51,66`). A transfer entry (no manager line, `correctable: 'transfer'`) is **not** reachable in the app; only qa's seed makes one.

**What each split successor must be to pass every check E passed:** `source_ref 'import'`, `replaces_entry_id = E`, dated E's date (G3, `0052` `check_import_entry`); its bank lines = its drafts' raw rows as a multiset per custodial/currency/amount (L4); no other custodial line (ruling §3); every other line on the P1 predicate (Suspense passes, `0052:249–259`); balanced (`0034:241`); H4 feed day (`0055:411`) and A2 opening (`0054:495`) as for E; ≥1 draft ("linked to no draft"). H4/A2 can only refuse by a race, as in POLY-219 (409 `import_check`).

## 2. Split (1 → n): met / changes / new
| Item | File:line | Status |
|---|---|---|
| Unique `journal_entry_replaces_entry_id_key` | `0033:24`; drizzle `packages/db/src/schema/ledger.ts:161` | **changes**: partial unique index `WHERE source_ref IS DISTINCT FROM 'import'` (seceng §3) + migration meta snapshot |
| X2 in `refuse_posted_draft` | `0056:25–33` | **met as built**: `r.replaces_entry_id = OLD.entry_id AND import AND this txn` already admits any import successor of E. Correction to sketch §2 and seceng §3's "widens" |
| X3, X4 (`check_draft_entry_live`, `0056:74–99`), X5a, M1, S1 (`0055:583`) | — | met, byte for byte |
| X5 `repoint_import_drafts` steps 3–4 | `0056:62–66` | **changes**: as built the first successor takes every draft and the second raises "links no draft". See Q1 |
| Routing mover (P6, P9) | new | **new** `poly_journal` definer granted to `poly_app` (precedent: `move_feed_start` `0055:366`, `remove_ledger_account`, `map_provider_account`) |
| `draft_link_own_entry`, `flip_raw_posted`, `drop_posted_lines` | `0040:237–276,393–395` | met: successor made this txn; OLD non-NULL so no flip/drop (P2) |
| `check_import_entry`, `check_import_feed`, `check_import_opening`, balance | `0052:156`, `0055:411`, `0054:495`, `0034:241` | met, per successor (P4) |
| Chain (`chain_entry` `0042:370`, `fields-v1.json`) | — | **met**: `replaces_entry_id` is encoded (field 10); n successors each encode E. Uniqueness is not a chain property; the verifier (`verify-v1.sql`) reads no key. No chain change — sketch confirmed |
| Ledger: `splitImportEntry` | new `packages/ledger/src/import-split.ts`; reuse `import-correct.ts:53–129` shape/role/original steps | **new**. Bank lines: see Q3 |
| `entryTrails` (up-walk) | `manual-reads.ts:242–258` | met for a successor (one parent). **New** read: successors of an original, for "each original shows what replaced it" |
| `postedRows`, `PostedRow` | `posting/src/list.ts:224–258`, `checks.ts:203` | **changes**: `splittable` flag (≥2 drafts, manager) |
| Route | new `…/journal-entries/{entryId}/split/+server.ts`; `schemas.ts:184` `ERROR_CODES`; `registry.ts` | **new** (Q5); P16 limit `entry`; P17 log event `journal.import_regrouped` (`log.schema.json` enum) |
| Pages | `PostedList.svelte`, `ImportPopover.svelte`, new `SplitDialog.svelte`, `TransactionsView.svelte`, `requests.ts`, `refusals.ts`; e2e `apps/web/tests/e2e/correct-imported.spec.ts` beside a new spec | **new** dialog; popover gains Split on a grouped row |

## 3. Combine (n → 1): what it adds
- **Link:** R names several originals; `replaces_entry_id` holds one. Needs a chained set (P10): a link table `journal_entry_original(entity_id, entry_id, original_id)` append-only, `ENABLE ALWAYS`, plus a deferred check that its rows equal R's encoded set.
- **Chain v2** (P11–P13): `chain_entry` (`0042:370–445`) writes `alg_version 2` for **every** new entry after the migration, v2 = v1 fields + R's sorted original ids. New `fields-v2.json`, `ENCODING.md` §v2, `vectors.json` v2 rows, `tests/db/helpers/chain-encoder.ts`.
  - **Existing entries:** untouched; stay v1; no stored hash rewritten (P12).
  - **Verifier:** `verify-v1.sql:89` `alg_version <> 1` → known set {1,2}; a v2 canonical branch; `downgrade` (`:91`) becomes live (POLY-189 item 5). `app.verify_chain()` embeds the file byte for byte (`0044:365`), so a migration re-creates it.
  - **Export fingerprint (POLY-110):** header carries the head's `alg_version` (`0044:241–248`, `export.ts:194`); a pre-cut-over export (head v1) still rechecks under the new verifier; the link table joins the export's table list (`export-lists` test) and `export.ts`'s fields import (`:6`).
  - **Backups:** `restore-lib.sh:413` `CHAIN_SQL` path; the link table's triggers join `LEDGER_TRIGGERS` (`:273`); drill restores a pre-cut-over dump and a mixed chain (P13). Rolling code back past the cut-over reads v2 links as `unknown_alg`: a forward-only change.
- X2 widens to "R lists OLD.entry_id in its originals, this txn"; X5 moves every draft of every original to R; X4 unchanged; P14's guards (all import, live, same entity, same date). New combine route at entity level; multi-select on Posted (none today).

## 4. Standing guards the build trips (measured at `8e722880`)
| Guard | Now | Split | + Combine |
|---|---|---|---|
| Migration files | 57 | 58 | 59 |
| `poly_journal` definers (`correct-import-catalog.test.ts:21–24`) | 27 | 28 | 29 (link check) |
| Of those that `UPDATE public.draft` | 1 | 2 | 2 |
| `poly_app` EXECUTE set (`pgtap/11_poly_app_grants.sql:133–158`) | pinned | +1 | +1 |
| `LEDGER_TRIGGERS` (`restore-lib.sh:273`) | 138 | 138 (Q1-A) | + link table's (≥3) |
| `ERROR_CODES` (`schemas.ts:184`) | 55 | 56 (one P5 code) | 56–57 |
| Registry operations | 41 | 42 | 43 |
Also: `DB_AREAS` (`infra/ci/changes.mjs:31`) gains each new db test name; `drill-trigger-list`, `02_rls_catalog`, `ledger-tables` (constraint list), `correct-import-guards.test.ts:139` (the "links no draft" text, if X5 changes), `openapi.json` regenerated, `log.schema.json`. Combine: `ledger-chain*`, `export-*`, `chain-vectors.test.ts`, `tests/infra/backup/**`.

## 5. Rows that already exist
Split: no row is written. Replacing the unique constraint with a partial index reads every `journal_entry` row to build the index (none can fail: the key was total). Combine: no row written; the link table starts empty; existing chain rows are not re-hashed. Staging (POLY-219 §9) holds no journal entries, so neither proves anything on a populated ledger.

## 6. Open points for the Principal
- **Q1. Who moves the drafts in a split.** (A) One mover: X5's trigger keeps steps 1–2 and stops moving; the routing definer moves drafts for a split *and* for the 1→1 correction (the server passes all of E's drafts). X4 and "linked to no draft" make any subset fail at commit. Contradicts P19's "no caller routing for 1→1". (B) Keep X5 for 1→1; a split first writes a plan (draft → group) through the definer, and X5 moves the k-th group on the k-th successor. Order-dependent, one more table. (C) X5 moves all to the first successor; the definer moves drafts between successors of the same E. Widens X2 to live-to-live moves. **Recommend A** (one path, fewest guard branches); seceng rules.
- **Q2. A successor's categories.** (A) every group posts to Suspense; (B) each group pre-filled with E's category when E has one manager account, else Suspense, editable per group; (C) the manager must categorise each group. **Recommend B.**
- **Q3. Bank lines of a successor.** P3 builds them from raw rows; the Principal requires the memo unchanged. They differ only if `cleanBankText` changed since E was posted. (A) copy E's line paired to each draft by account, amount and memo = `cleanBankText(payee)`, refuse when no exact pairing; (B) rebuild from raw rows (P3). **Recommend A**: it meets both, and an unpairable entry is refused, not rewritten.
- **Q4. A successor's description.** (A) the posting rule (shared payee, else "n transactions, date"); (B) E's description for all. **Recommend A**, editable.
- **Q5. Route.** (A) new `/split` (and later `/combine`); (B) a `kind: 'split'` on `/correct`. **Recommend A**: different body and log event (P17).
- **Q6. Transfer entries.** Split them too (each leg to Suspense) for POLY-71, tested on qa's seed only, since the app cannot make one. **Recommend yes**: no extra server code; no e2e.
- **Q7. One loop or two.** See §7.

## 7. Cost (unmeasured, per role)
| Role | (a) split | (b) split + combine |
|---|---|---|
| architect | 20 | 30 |
| seceng | 14 | 26 |
| ux-designer | 16 | 24 |
| backend-lead | 14 | 32 |
| frontend-lead | 30 | 44 |
| qa-engineer | 26 | 46 |
| **Total** | **~$120** | **~$200** |
Combine as its own later loop: ~$95 (a fresh loop's plan and gates, ~$15 more than in one). **Recommend two loops**: split now (no chain change, reachable, replaces Q4 of POLY-219); combine as a new issue gated on chain v2, with POLY-189 item 5 riding and POLY-71's manual match blocked on it. One loop doubles the review surface and puts the first chain version change behind a UI build.
