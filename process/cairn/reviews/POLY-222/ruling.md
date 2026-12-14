# POLY-222 ruling: ungroup a posted imported entry (architect)

Rules to: the Principal's decisions on POLY-222.md @ `1e8cb3fb` (name "Ungroup"; D3, D4 as drawn; D8 up front; P6; Q2-B, Q4-A, Q5-A, Q6; D2, D5–D7, D9–D13 as drawn), seceng's preconditions and crossings @ `0b784a3d` (P1–P19, C1–C3, A1–A5, Q3a–Q3c), the drawing @ `7c08b8e9` with ux-designer-222's redraw for the name and D8 (its state names and copy rule; this ruling names data and codes only), and the inventory @ `7945c2a7`. Tree read at `1e8cb3fb`. Combine is POLY-223 and nothing here builds it. Numbers marked (unmeasured) gate nothing.

## 1. What is built

A manager ungroups a live `import` entry E that holds two or more bank transactions. In one transaction the ledger writes one reversal V of E and n ≥ 2 successors R1…Rn, each `import`, `replaces_entry_id = E`, dated as E, in the order the body lists the groups. Each successor holds the drafts of its group, its bank lines copied from E's lines paired one to one with those drafts, and one manager line on the group's category for the negated sum. No raw row, draft field or bank line changes except each draft's `entry_id`. The chain does not change (`replaces_entry_id` is already encoded, `fields-v1.json:3`).

## 2. Database: migration `0057_ungroup_imported.sql` (one file, custom)

Order: (1) the key, (2) X5 narrowed, (3) the mover, (4) postconditions. Runs as `poly_owner`, `poly_journal` for the definer, as 0056 does.

**2.1 The key.** `ALTER TABLE public.journal_entry DROP CONSTRAINT journal_entry_replaces_entry_id_key;` then `CREATE UNIQUE INDEX journal_entry_replaces_entry_id_key ON public.journal_entry (replaces_entry_id) WHERE source_ref IS DISTINCT FROM 'import';` The name is kept. A NULL marker is "distinct from 'import'", so NULL-marker and hand-marker replacements stay unique (the memory "CHECK passes on NULL" holds the other way here: test the NULL row). Drizzle: `packages/db/src/schema/ledger.ts:161` becomes `uniqueIndex('journal_entry_replaces_entry_id_key').on(t.replacesEntryId).where(sql\`${t.sourceRef} IS DISTINCT FROM 'import'\`)`, and the meta snapshot follows.

**2.2 X5 narrowed (A3).** `CREATE OR REPLACE FUNCTION app.repoint_import_drafts()`: the DECLARE drops `v_n`, steps 1–2 stay byte for byte (`0056:54–61`), steps 3–4 (`0056:62–66`) are removed, then `RETURN NULL`. Owner, trigger `journal_entry_41_import_repoint`, its WHEN and `ENABLE ALWAYS` are unchanged. The function keeps its name; its `prosrc` holds no `UPDATE`.

**2.3 The mover `app.route_import_drafts(p_successor uuid, p_drafts uuid[]) RETURNS integer` (P9, A4).** `poly_journal`, `LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''`. Body, in order:
1. `v_user := app.current_user_id()`; `app.tx_identity` kind for `pg_current_xact_id_if_assigned()` must be `'session'` and `v_user` non-NULL; else 42501 `no user in context` (the `move_feed_start` form, `0055:300–303`).
2. Read the successor: `id = p_successor AND source_ref = 'import' AND reverses_entry_id IS NULL AND replaces_entry_id IS NOT NULL AND created_txid = pg_current_xact_id()`, into `v_entity`, `v_original`. Not found: 42501 `journal entry % is not an import replacement of this transaction`.
3. `NOT app.has_role(v_entity, 'manager') OR app.seat_locked(v_entity, v_user)`: 42501 `a draft is routed only by a manager`. (`poly_journal` holds EXECUTE on both, `0034:118`, `0055:146`.)
4. `p_drafts` NULL, cardinality < 1 or > 200, or `cardinality(p_drafts) <> (SELECT count(DISTINCT x) FROM unnest(p_drafts) x)` (a duplicate or a NULL element): 22023 `a draft list is 1 to 200 distinct ids`.
5. `UPDATE public.draft SET entry_id = p_successor WHERE entity_id = v_entity AND entry_id = v_original AND id = ANY (p_drafts)`; `GET DIAGNOSTICS v_n = ROW_COUNT`; `v_n <> cardinality(p_drafts)`: 42501 `a draft named is not a draft of journal entry %` (v_original). Return `v_n`.
- The entity is taken from the successor and every row the UPDATE can touch carries it, so another entity's draft id matches no row and refuses at step 5. This is A4's "entity from the draft, entry's equal to it" in a set form; seceng to confirm at conditions.
- X1–X3 still hold at the row through `refuse_posted_draft` (unchanged, C1): only `entry_id` changes, NEW is an `import` successor of OLD's entry made this transaction, OLD's entry reversed this transaction.
- `REVOKE EXECUTE … FROM PUBLIC; GRANT EXECUTE … TO poly_app;` nothing else.

**2.4 Postconditions** (catalog only, as `poly_owner`): `pg_indexes` holds `journal_entry_replaces_entry_id_key` as UNIQUE with the predicate, and `pg_constraint` no longer does; `route_import_drafts` has `prosecdef`, owner `poly_journal`, `proconfig` `search_path=""`, `has_function_privilege('poly_app', …, 'EXECUTE')` true, PUBLIC false; exactly one `poly_journal` definer has `UPDATE public.draft` in `prosrc`, and it is `route_import_drafts` (SC3 pin); `repoint_import_drafts`'s `prosrc` has no `UPDATE`.

**2.5 Rows that already exist.** No statement writes a row. Building the index reads every `journal_entry` row; none can fail because the full key held. Every other statement is catalog only. Staging has no journal entries (POLY-219 §9), so no staging read is owed.

## 3. Ledger

**3.1 The one pairing function** `pairBankLines(lines, rows)` in new `packages/ledger/src/pair.ts`, pure, exported from `@poly/ledger`:
- `lines: { custodialAccountId, currency, native /* signed */, memo: string | null }[]` (E's locked lines, line order); `rows: { id, custodialAccountId: string | null, currency, amount /* signed */, memo: string /* the caller's cleaned payee */ }[]`.
- Key: custodial id, currency, amount as integer cents (`cents()`), memo as stored. A `null` line memo pairs with nothing.
- Returns `Map<rowId, lineIndex>` only when it is a bijection (Q3a): equal counts, and for every key the same count on both sides; within a key, lines are assigned in line order to rows in id order (they are byte-identical, so the choice cannot change a bank line). Otherwise `null`. Never "first line that fits".
- The cleaner is not in `@poly/ledger` (the layer allows only db and tenancy, `layers.json:13`): callers pass the payee already through `cleanBankText(payee, BANK_TEXT_MAX)` (`@poly/import`, re-exported by `posting/src/text.ts`; `list.ts:36` `payeeOf`).

**3.2 `routeImportDrafts(tx, successorId, draftIds)`** in new `packages/ledger/src/import-route.ts`, the only file that names `route_import_drafts` (`layers.json` `reservedLiterals`).

**3.3 `correctImportEntry` (A1, A2).** `import-correct.ts:92`: after `insertEntry(… { replaces: entryId })`, read E's draft ids as the caller (`draft d WHERE d.entity_id = E's entity AND d.entry_id = E`) and call `routeImportDrafts(R, all of them)`. The `/correct` body is unchanged (no draft ids). Everything else in POLY-219 §3 stands.

**3.4 `ungroupImportEntry(tx, entityId, entryId, body, bankText)`** in new `packages/ledger/src/import-ungroup.ts`. Body: `{ groups: { rawTransactionIds: string[]; description: string; accountId: string }[] }`. Steps in order:
1. **Shape:** 2 to `MAX_GROUP_ROWS` (200) groups; each 1 to 200 ids, UUIDs; `description` passes `checkField(…, true)`; `accountId` a UUID. Otherwise `LedgerInputError('invalid')` (400 at the route; the zod schema refuses first).
2. **Role:** `checkCaller` as in `import-correct.ts:43–48`.
3. **The original:** as `import-correct.ts:56–66`: missing `LedgerRefused`; a reversal or not `import`: `not_correctable`; reversed: `already_corrected`.
4. **Read as the caller:** E's drafts with raw `id`, `amount`, `currency`, `payee`, provider account's `custodial_account_id`; E's lines with `line_no`, account, its `custodial_account_id`, currency, native, base, fx_rate, memo. Fewer than 2 locked lines: `not_correctable`.
5. **Partition (P5, P7):** the body's ids, flattened, equal E's drafts' raw ids as sets with no id twice; else 422 `ungroup_groups`. An id of another entity, of another entry, unknown or malformed answers the same body. Each group's bank sum (cents) is non-zero; else 422 `ungroup_groups` with `group` (1-based).
6. **Pairing (Q3):** `pairBankLines(lines, rows with memo = bankText(payee))`; `null`: 409 `ungroup_unmatched`.
7. **Savepoint** (`atSavepoint`):
   - `writeReversal(E)`; 23505 on `journal_entry_reverses_entry_id_key`: `already_corrected`.
   - For each group k in body order: `insertEntry({ postingDate: E's, description_k, sourceRef: 'import' }, { replaces: E })`, then `routeImportDrafts(R_k, group k's draft ids)`.
   - Under the counter lock (taken by the first insert): each `accountId_k` against `postableAccounts` (P1): inactive: 422 `inactive_account` `{ group: k }`; off P1 or unknown: 422 `not_postable` `{ group: k }`.
   - `insertLines(R_k)`: first group k's paired bank lines, copied from E (account, currency, native, base, fx_rate, memo) in E's line order; then one manager line: `accountId_k`, `'USD'`, native = base = −(sum of the group's bank natives), no memo.
8. Returns `{ reversal: { entryId, journalNumber }, entries: { entryId, journalNumber }[] }` in group order.
- No date check: G3 holds each successor to its rows' date, which is E's.

**3.5 Reads.**
- `bankLinesOf` (`manual-reads.ts:282`) also selects `tree.custodial_account_id`, `l.currency`, `l.native_amount::text`; `BankLine` gains `custodialAccountId`, `currency`, `native`. These stay server-side: `PostedRow.bankLines` keeps its four fields (`checks.ts:201`); `list.ts` maps.
- **Sibling read** (D10): in `entryTrails`' one query (`manual-reads.ts:245–258`), the `'original'` rows gain `successors`: `(SELECT json_agg(json_build_object('entryId', s.id, 'journalNumber', s.journal_number::text, 'rawTransactionId', (SELECT min(d.raw_transaction_id::text) FROM public.draft d WHERE d.entity_id = s.entity_id AND d.entry_id = s.id)) ORDER BY s.journal_number) FROM public.journal_entry s WHERE s.entity_id = ${entityId} AND s.replaces_entry_id = o.id)`. No extra round trip. `TrailEntry` and `ManualTrailEntry` gain `replacedBy: { entryId, journalNumber, rawTransactionId: string | null }[]` on an `'original'` (empty on a reversal). It carries no actor (P18). The page reads "Ungrouped" when `trail[0].replacedBy.length > 1`, else "Corrected".

## 4. Posting

- `checks.ts`: `entryDescription(payees: string[], postedDate: string): string`: the one shared payee, else `` `${n} transactions, ${shortDate(date)}` `` (Q4-A); `write.ts:171` calls it, and the dialog pre-fills each group with it (client-safe subpath `@poly/posting/checks`).
- `PostedRow` gains `ungroupable: 'yes' | 'one_line' | 'unmatched'` (D8). In `postedRows` (`list.ts:224–258`), per entry: `one_line` when E has fewer than 2 locked lines; `yes` when fewer of E's rows are loaded than E has locked lines (a group cut by `POSTED_LIMIT`: offered, the server decides); otherwise `pairBankLines(bank, loaded rows with payeeOf)`, with `null` giving `unmatched`. Computed in memory: no extra query (unmeasured).
- New `packages/posting/src/ungroup.ts`: `ungroupEntry(tx, entityId, entryId, body)` = `ungroupImportEntry(…, payeeOf)`. The route calls it, so the read and the route share one pairing and one cleaner.

## 5. Route `POST /api/v1/entities/{id}/journal-entries/{entryId}/ungroup` (Q5-A)

- `schemas.ts`: `journalUngroupBody = z.strictObject({ groups: z.array(z.strictObject({ rawTransactionIds: z.array(z.uuid()).min(1).max(MAX_GROUP_ROWS), description: handText, accountId: z.uuid() })).min(2).max(MAX_GROUP_ROWS) })`; `journalUngrouped = z.strictObject({ reversal: handPosted, entries: z.array(handPosted).min(2) })`; `journalError` gains `group: z.int().min(1).max(MAX_GROUP_ROWS).optional()`; `ERROR_CODES` gains `'ungroup_groups'`, `'ungroup_unmatched'`.
- Handler: the `/correct` form (`…/correct/+server.ts`): `readCappedBody(…, JOURNAL_BODY_MAX_BYTES)`, `limit('entry')` (P16), lower-cased params, `withSession` → `ungroupEntry`. A commit-time gate (`journalRefusalGate`, not G6): 409 `import_check`. Otherwise `answerJournalRefusal`, which gains the two codes and passes `group`.
- Log (P17): `journal.import_ungrouped` with `entity_id`, `draft_count` (exists, 1–200) and new `entry_count` (integer 2–200, `log.schema.json`). Nothing else.
- Registry: one operation; `openapi.json` regenerated.

| HTTP | Body | When |
|---|---|---|
| 201 | `{ reversal, entries }` | done |
| 400 | `invalid` | shape |
| 403 | `forbidden` | viewer, or role lowered mid-request (the definer's 42501 re-reads the role) |
| 404 | `not_found` | non-member, locked seat, unknown, foreign or malformed id |
| 409 | `already_corrected` `{ by?, at? }` | E already reversed (corrected or ungrouped first) |
| 409 | `ungroup_unmatched` | no exact pairing (D8; the page disables Ungroup first, except on a cut group) |
| 409 | `import_check` | a commit-time import check refused (a race only, unmeasured) |
| 413 | `too_large` | body over 131072 bytes (200 long descriptions can reach it) |
| 422 | `ungroup_groups` `{ group? }` | not a partition of E's transactions; or group k sums to zero |
| 422 | `inactive_account` / `not_postable` `{ group }` | group k's category, read under the lock |
| 422 | `not_correctable` | E is a reversal, not `import`, or has one bank line (never offered) |
| 429 | `too_many` | rate limit |

A group summing to zero can only arise from three or more lines. The page blocks Post with a note on that entry (ux-designer adds it to the redraw); `ungroup_groups` shows `#refused-generic` (the redraw @ `48880e31`), and so does `not_correctable`.

## 6. Who builds what (sub-issue `paths`)

| Role | Owns |
|---|---|
| backend-lead | `packages/db/migrations/0057_ungroup_imported.sql`, `packages/db/migrations/meta/**`, `packages/db/src/schema/ledger.ts`, `packages/ledger/src/{pair,import-route,import-ungroup,import-correct,manual-reads,errors,chart-types,index}.ts`, `packages/posting/src/{list,checks,write,ungroup,index}.ts`, `apps/web/src/routes/api/v1/entities/[id]/journal-entries/[entryId]/ungroup/+server.ts`, `apps/web/src/lib/api/{schemas,registry}.ts`, `apps/web/src/lib/server/journal.ts`, `apps/web/openapi/openapi.json`, `packages/config/log.schema.json`, `layers.json` (`reservedLiterals` only) |
| frontend-lead | `apps/web/src/lib/transactions/{UngroupDialog.svelte,UngroupDialog.css,ungroup.ts,ImportPopover.svelte,PostedList.svelte,TransactionsView.svelte,requests.ts,refusals.ts,types.ts,LineGrid.svelte}`, its e2e specs and `apps/web/tests/e2e/expected-waits.json` entries |
| qa-engineer | `tests/db/**` (new `ungroup-*.test.ts`; the pins in §7), `infra/ci/changes.mjs` (`DB_AREAS` names only), `packages/ledger/src/pair.test.ts`, web unit tests (`manual-contract`, `openapi-contract`, `rows.ssr`, `correct-import.test.ts` fixtures, new `ungroup.test.ts`), `apps/web/tests/e2e/ungroup.spec.ts` and its fixtures |
| ux-designer | `docs/DESIGN/**` (the redraw; the zero-sum note) |
| architect / seceng | `process/cairn/reviews/POLY-222/**`, `docs/ARCH/**` / `docs/SECURITY/**` |

The test seam qa writes against first: `ungroupImportEntry` and `pairBankLines` from `@poly/ledger`, `ungroupEntry` from `@poly/posting`, the route body above, and raw `SELECT app.route_import_drafts(…)` as `poly_app` in a session transaction.

## 7. Standing guards the build trips (measured at `1e8cb3fb`)

| Guard | Now | After | Who updates |
|---|---|---|---|
| Migration files (`packages/db/migrations/*.sql`) | 57 | 58 | backend |
| `poly_journal` definers (`tests/db/correct-import-catalog.test.ts:21–24`) | 27 | 28 | qa |
| Of those with `UPDATE public.draft` (SC3) | 1 (`repoint_import_drafts`) | 1 (`route_import_drafts`) | qa |
| `poly_app` EXECUTE set (`tests/db/pgtap/11_poly_app_grants.sql:134–151`) | 34 | 35 | qa |
| `LEDGER_TRIGGERS` (`infra/backup/restore-lib.sh:273`) | 138 | 138 | none |
| `ERROR_CODES` (`apps/web/src/lib/api/schemas.ts:184`) | 55 | 57 | backend; qa asserts the names (`manual-contract.test.ts`) |
| Registry operations (`method:` in `registry.ts`) | 41 | 42 | backend; qa (`openapi-contract`) |
| `reservedLiterals` (`layers.json:37`) | — | + `route_import_drafts` → `packages/ledger/src/import-route.ts` | backend |
| `log.schema.json` properties | — | + `entry_count` | backend; qa asserts no `dropped` |
| `DB_AREAS` (`infra/ci/changes.mjs:31`) | — | + each new db test name | qa |
| `correct-import-guards.test.ts:139` ("links no draft") | asserts X5 step 4 | becomes "is linked to no draft" at commit (`0052:188`) | qa |
| Chain, export, backup, drill | — | unchanged | none |

## 8. Traps, each with the test that catches it

1. Pairing on account and amount only: two equal-amount lines, different payees, ungrouped apart; each successor's bank memo equals its own draft's cleaned payee (Q3c). Plant: drop memo from the key.
2. "First fit" instead of a bijection: E with a line memo planted to differ from its row: route 409 `ungroup_unmatched`, journal counter unchanged; and the same fixture's Posted row reads `ungroupable: 'unmatched'` (one fixture for read and route).
3. X5 steps 3–4 kept: a 3-draft entry into 2 groups; every draft on its own group's successor, counts 2 and 1. Catalog: `repoint_import_drafts` has no `UPDATE`.
4. The correction no longer moves drafts: POLY-219's route tests stay green (a missed `routeImportDrafts` fails X4 at commit); assert the 1→1 body still refuses a `draftIds` field (400).
5. The mover without its checks (A5): raw `poly_app` calls with another entity's draft, a draft of a live entry, a target not a successor of this transaction, a successor of another original, a viewer session, a NULL element, a duplicate: each refused with its exact text, the draft row unchanged. Plant each check removed in turn.
6. The partial index's predicate widened or dropped: a second hand correction of one entry is 23505; two NULL-marker replacements of one entry are 23505 (test the NULL row first).
7. A bank line from the body: cast extra bank fields into a group; every successor's bank lines equal E's paired lines byte for byte.
8. Reconciled balance: per custodial account, the sum of live lines is the same before and after; `app.verify_chain` is `ok`.
9. "201" with some drafts moved: no draft links a reversed entry; every raw row stays `posted`, `dedup_hash` unchanged (P2).
10. Partition: one group; a draft twice; an id of another entity and an unknown id give byte-identical 422 bodies (P7); a zero-sum group gives `{ group }`.
11. `SET CONSTRAINTS ALL IMMEDIATE` (T2) on the routed path: refused, fails closed.
12. A successor ungrouped again (2+ drafts) succeeds; E ungrouped again is 409 `already_corrected`.
13. A viewer's trail has no `actorId` at any depth, `replacedBy` included.
14. A transfer (Q6) on qa's seed: the seed's bank memos must equal the cleaned payees, or the row reads `unmatched`. Each leg to Suspense, both successors balance.
15. A cut group: with `POSTED_LIMIT` lowered in the test, a group split by the cut reads `ungroupable: 'yes'`.
16. `ERROR_CODES`: assert the two names, not only the length 57.

## 9. Size

The inventory's split estimate stands: about $120 (unmeasured), against POLY-219's measured $111.16.

## Addendum 1 (the two seam gaps found by frontend-lead-222; read at `9e6d9b7a`)

- **A1.1 A row's bank line.** `PostedRow` gains `bankLine: number | null`: the 0-based index into its entry's `bankLines` that the read's `pairBankLines` call gave this row. It is `null` when `ungroupable !== 'yes'`. `pairBankLines` sorts `rows` by id itself, so the read and the route pair identically whatever order their callers pass. The dialog lists the entry's `bankLines` in order. For line i it takes the raw id from the row with the same `entryId` and `bankLine === i`. A group's `rawTransactionIds` are the raw ids of the lines the manager put in it. The server never reads an index; it partitions by raw id and pairs again itself (§3.4 steps 5–6).
- **A1.2 A cut group is read whole (the lead's lean).** In `postedRows`, after `bankLinesOf` (`list.ts:234`), "short" entries are the loaded entries whose loaded rows number fewer than their locked lines. That can only be the entry cut at `POSTED_LIMIT` and the focused row's entry. Those entries take one more read: `rawRead(sql\`${base} AND d.entry_id IN (short) AND r.id NOT IN (loaded)\`, POSTED_ORDER, 2 * MAX_GROUP_ROWS)`, appended before the rows are built. `cutAtLimit` (`list.ts:302`) also keeps any row that shares a journal number with a focused row. Cost: no extra query on a page with no short entry; one query of at most 398 rows when there is one (unmeasured, beside A2's two).
- **A1.3 Consequences.** `ungroupable` becomes exact. §4's cut-group rule ("`yes` when fewer rows are loaded") is void, and so is trap 15. Trap 15 now reads: seed 98 single-row entries and one 3-row entry so the cut falls inside it. Posted lists all 3 rows, each with its `bankLine`. A focused row of a 2-row entry past the cut lists both rows. `409 ungroup_unmatched` now comes only from a race between read and post (a deploy that changes `cleanBankText`). The page shows it as `#refused-generic`, and ux-designer-222 removes `#refused-unmatched`.
- **A1.4 Path.** §6's `apps/web/src/lib/transactions/ImportPopover.svelte` is `apps/web/src/lib/journal/ImportPopover.svelte`.

## Note on §3.1 (the pairing key's amount; changes no behaviour, not an addendum)

`pairBankLines` keys the amount by exact equality at the journal's scale (4 decimals, as `raw_transaction.amount` and `journal_line.native_amount` store it), not as integer cents. `cents()` (`manual.ts:40`) refuses zero and negative amounts, so it could not key bank lines at all. A malformed amount, a `null` line memo or a `null` row custodial id makes the result `null`. No reachable amount pairs differently under the two keys. Every bank line of a live `import` entry was written by `post()` (`write.ts:158–172`) after G5 refused any non-whole-cent amount (`checks.ts:359`, `scaled(amount) % 100n !== 0n`). A correction or an ungroup only copies those lines (`import-correct.ts:92`, §3.4). So every amount pairing reads is a whole number of cents, and equality at scale 4 and equality in cents agree on every such pair. Trap 1 and SC11 test the memo half of the key and are unchanged.

## Note on §3.5 (which trail entry carries `replacedBy`; changes no behaviour, not an addendum)

§3.5's "`trail[0].replacedBy`" is wrong. `entryTrails` sorts by depth ascending, and at equal depth it puts the reversal first (`manual-reads.ts:266`). So `trail[0]` is the reversal, whose `replacedBy` is always empty. The field is on the immediate original: the first trail entry with `role === 'original'`, which is depth 1 and `trail[1]` in practice. The page and the tests read "Ungrouped" when that entry's `replacedBy.length > 1`, else "Corrected". qa's reds @ `6cc4d975` already read it this way. The data and the read are unchanged.

## Note on §7 (definer lists the table missed; changes no behaviour, not an addendum)

`app.route_import_drafts` is a non-trigger `poly_journal` definer that `poly_app` executes, as ruled in §2.3. Three definers of that shape already exist: `remove_ledger_account`, `map_provider_account` and `move_feed_start`. It reads `app.tx_identity`. Every list that names definers of that shape, or every `poly_app` EXECUTE, or every `tx_identity` reader, gains it. The grep that found these ran on `move_feed_start` and `remove_ledger_account` across the tree outside `docs/` and `process/`.

| List | Gains | Who edits |
|---|---|---|
| `packages/db/sql/definers.json` | `{ "function": "app.route_import_drafts(p_successor uuid, p_drafts uuid[])", "owner": "poly_journal", "execute": ["poly_app"] }` | backend |
| `infra/postgres/gate-check.sql:87` (owner and EXECUTE triples) | `('app.route_import_drafts(uuid,uuid[])', 'poly_journal', 'poly_app')` | backend |
| `infra/postgres/gate-check.sql:154` (the `poly_app` EXECUTE allowlist) | `('app.route_import_drafts(uuid,uuid[])')` | backend |
| `tests/db/ledger-chain-grants.test.ts:160–178` (`NOT_TRIGGERS`) | the signature, returning `integer`, a definer | qa |
| `tests/db/second-step-gates.test.ts:845–856` (`poly_app`'s EXECUTE set) | the signature, with no exact-call guard and no step-up (P15) | qa |
| `tests/db/pgtap/07_identity_marker.sql:144` (functions reading `tx_identity`) | `route_import_drafts`, in C-collation order | qa |
| `packages/tenancy/permission-matrix.json:514` (the "enforced by" note for Post … Correct entry) | Ungroup, enforced by `app.route_import_drafts` (session identity, then manager and unlocked seat) | seceng |
| `tests/db/posting-schema.test.ts:153` | comment only: `draft UPDATE(entry_id)` is now used by `route_import_drafts`; the privilege is unchanged | qa |

None in `infra/backup/**` or the drill: they list triggers only, and §2 adds no trigger. Seceng rules each pin's form (`9e6d9b7a` conditions and its follow-up).

## Note on §3.5: the original's import line (design check V1 @ `a2580d86`; a read-only field, not an addendum)

The lead took form (a). It replaces the form (b) note committed at `aa5db1c1`.
- **The field.** `TrailEntry` (`manual-reads.ts:116`) and `ManualTrailEntry` gain `description: string`. It is the trail entry's own `journal_entry.description`, which `entryTrails` already selects (`manual-reads.ts:252`, `o.description` and `r.description`). The mapping at `:267` passes it, and `trailOf` (`posting/src/list.ts:221`) copies it. No query changes. The trail is page data and is not in `openapi.json`, so there is nothing to regenerate.
- **The line.** For an original that held two or more bank transactions: "Imported from <account> · <institution> via <provider> · <bank date> · <original's description> · <n> bank transactions · <signed total>". An original with one row keeps that row's payee.
- **Exposure.** Under RLS, a viewer already reads the live entry's description on every Posted row. The original's is the same column of an entry in the same entity, and it carries no actor (P18). seceng-222 confirms in writing before backend pushes.
- **backend-lead:** `TrailEntry`, `ManualTrailEntry`, the `entryTrails` map, `trailOf`.
- **frontend-lead:** the original's line in `apps/web/src/lib/journal/ImportPopover.svelte` reads the original's `description`.
- **qa:** on a 3-row ungroup, the original's trail entry has `description` equal to E's description. Its line contains that description, "3 bank transactions" and the signed total, and no row's payee. Shown red before backend pushes.
