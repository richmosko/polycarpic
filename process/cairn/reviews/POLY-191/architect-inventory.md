# POLY-191 architect inventory (tree at b77c90a8)

Inventory only; no ruling. Every count is read from the tree, not from ARCH. Section 7 holds the decisions for the Principal, each with options and a recommendation.

## 1. Acceptance criteria against the tree

| # | Criterion | State | Where |
|---|---|---|---|
| 1 | One draft per raw row; re-running the draft step makes no duplicate | open | No `draft` table, no draft step. `packages/posting/src/index.ts` is one line (`name`). The raw side is idempotent already: `UNIQUE (entity_id, dedup_hash)` (0037:86), `ON CONFLICT DO NOTHING` (`packages/import/src/ingest.ts:72`) |
| 2 | Group only within one bank date (G3) | open | `raw_transaction.posted_date` exists (0037:78); nothing reads it for grouping |
| 3 | Confirm enforces G1 to G6, posts through `@poly/ledger`, names the failed gate | open | No `confirm`, no GateResult. Ledger side: see §4 |
| 4 | Same transaction: raw rows flip to `posted`, `source_ref` links; a posted raw row refuses UPDATE and DELETE | part-met | Freeze met: `app.refuse_posted_raw` + `raw_transaction_90_frozen` / `_91_no_truncate`, ENABLE ALWAYS (0038:330-344), tested at `tests/db/import-policies.test.ts:169`. Flip open: **no role holds UPDATE on `raw_transaction`** (0038:76-81, 115-121), and two pgtap pins say so (`tests/db/pgtap/02_rls_catalog.sql:46`, `11_poly_app_grants.sql:52` "neither role gets status on raw_transaction") |
| 5 | Viewer sees drafts; manager+ confirms; viewer never sees raw payload | part-met | Payload met: `raw_transaction_payload_select` is manager+ (0038:85), tested by POLY-64 ruling test 11. Drafts and confirm open |
| 6 | A rule applied to a draft is visible and overridable | open | No `rule` table |
| 7 | Review screen designed first, with empty, loading, gate-failure states | in progress | POLY-191a. `apps/web/src/routes/transactions/+page.svelte` is a 5-line `EmptyState`; reference `docs/DESIGN/styled-screens/transactions.html` |

## 2. What ARCH specifies, and where it is silent or disagrees with the tree

Specified (ARCH line numbers in `docs/ARCH/index.html`):
- §3.2a (l.612-627): seven gates, a GateResult the modal shows live, Post disabled until all pass, "the database re-checks G1, G2, G4 and G5 at commit". A manual entry skips G3-G5.
- §3.2 bullets, counted: 1 balanced, 2 append-only, 3 two-way link, 4 single posting date, 5 same-entity legs, 6 actor recorded, 7 Journal ID. The gate table's cross-references (G1 §3.2.1, G2 §3.2.5, G4 §3.2.3, G6 §3.2.6) land on the right bullets.
- §3.2.3: link held on the draft side (many drafts → one entry); `source_ref` only marks the entry as import-sourced; "a check ensures a posted raw row always has an entry".
- §3.1 table row `draft, rule, transfer_match` (l.270): one draft per raw row; draft carries proposed lines as JSON with the custodial leg locked, and an actor; a posted draft carries exactly one `entry_id`; rule carries `auto_post` + `auto_post_by_user_id`. ERD: `RAW_TXN ||--|| DRAFT`, `DRAFT }o--o| JOURNAL_ENTRY`.
- Flow A (split) and Flow B (group) are defined in DESIGN (`design-system-spec.md:548,550`), not in ARCH. Flow A: Post disabled until the split total equals the raw row's total.
- §2.2: posting's contract is "draft queue, confirm(draftId), rule engine, matcher, reconciliation"; consumes db, import, ledger, securities (matches `layers.json`).
- §4.2 Flow: worker ingests → posting proposes → user confirms → ledger posts → "Po->>I: mark row posted".
- §2.4: Transactions = Exceptions / Pending / Posted tabs with count badges; PendingInbox + ImportStatus (posting + import), PostedJournal (ledger), journal-entry modal (EntryDraft in, GateResult out), all M2 except CIT exceptions (M3).

Silent:
- S1. Who makes drafts, and under which marker (worker in the poll's transaction, a trigger, or web). Decision D3.
- S2. The draft's actor when the worker proposes it. §3.2.6 says drafts carry a forced actor; the only stamp built (`journal_entry_stamp`, 0034:145) accepts kind `session` only.
- S3. The draft table's own lifecycle: no freeze on a posted draft (it is not in §3.2.2's append-only list), and no status column is specified.
- S4. Sign convention between a raw amount and its locked line. Fake rows are negative for outflows (`fake.ts:31`); ledger lines are debit > 0. Same sign on both sides works for cash (asset) and for a card (liability); ARCH never says so.
- S5. Which ledger account is "the custodial's cash account (its liability account for a credit card)". `subAccountFor` (custodial.ts:179) takes a nature class and cannot return the card's liability account (nature null). An unmapped provider account (`provider_account.custodial_account_id` is nullable) has no locked leg at all.
- S6. Currency. Raw rows carry a currency (0037:80); posting needs base = native; no FX path exists. The fake source is USD only.
- S7. The GateResult shape, and the signature of `confirm` for a group (§2.2 says `confirm(draftId)`, §3.2a says "a draft or group of drafts").
- S8. Rule shape beyond `auto_post`: the match fields and what a rule sets.
- S9. Offset accounts. The seeded chart (§3.6) has only the roots `4 Income`, `41`, `42`, `5 Expenses`, `19 Suspense` as non-custodial targets. No ledger function lists accounts or creates an income/expense account (account creation is POLY-65's chart editor).

Disagrees with the tree:
- C1. §3.2.6 ends "The rule and system kinds arrive with auto-post (POLY-64)". POLY-64 built no auto-post, and this loop keeps auto-post out. Stale reference.
- C2. §3.2a and SECURITY §4.2.1 (row "Post, Split, Group…") say the database re-checks G4 and G5. Nothing in the tree does; this loop must build them or ARCH and SECURITY change.
- C3. §3.2.2 lists `raw_transaction where status = 'posted'` with the poly_purge DELETE exception. `app.refuse_posted_raw` (0038:330) has no purge exception. Harmless until a raw row is posted, which this loop makes possible.
- C4. §4.2 Flow shows posting calling import to "mark row posted"; `@poly/import` exports no such function and holds no UPDATE grant. §2.1 says the flip happens "inside one database transaction owned by posting". The Flow arrow needs redrawing whichever way D5 goes.
- C5. §2.2 names `securities` as a posting dependency; this loop needs none (G7 is out). Not a defect; the allow-list stays.

## 3. What POLY-64 left that this loop consumes

- `raw_transaction` (0037:72-96): id, entity_id, connection_id, batch_id, provider_account_id, posted_date (finite), amount numeric(20,4) not NaN, currency `^[A-Z]{3}$`, payee ≤ 200, memo ≤ 500, provider_txn_id ≤ 200, dedup_hash 32 bytes, status `draft|posted` default `draft`. Unique (entity_id, dedup_hash) and (entity_id, id). Composite FKs to provider_account and import_batch, none cascading.
- `raw_transaction_payload` (0037:99-104): one row per raw row, ≤ 64 KB, no UPDATE grant for anyone.
- Grants and policies: poly_app SELECT (visible_entities) + column INSERT (manager); poly_worker SELECT/INSERT scoped to job entity + connection + linker's manager role (0038:115-121). No UPDATE or DELETE on either table for any login role. TRUNCATE refused on all six import tables (0038:343-355).
- `import_batch.needs_category` exists (0037:15, schema `import.ts:79`) and is written by nobody; §2.4's ImportStatus wants it.
- `@poly/import` exports (`index.ts`): adapter types, `dedupHash` and helpers, `fakeAdapter`, `FAKE_ACCOUNTS`, `ingest`, `recordFailedBatch`, `linkFake`, `mapAccount` and five error classes. No read API for raw rows.
- Worker today: `apps/worker/src/jobs/import-poll.ts:23` runs `ingest` inside `withSystem('import_poll', target, grant, …)`; nothing after it.
- POLY-64 deferred to this loop: the confirm half of its old criterion 3 (now criteria 3-4 here; `arch-inventory.md:40,52`); `draft` and `rule` (`arch-inventory.md:72`); the restore drill's `LEDGER_TRIGGERS` gaining the raw freeze triggers "in POLY-191, when they start to matter" (`arch-inventory.md:130`, `arch-ruling.md:207`). Advisory 2 (connection delete with raw rows) went to POLY-194, advisory 1 (real credentials) to POLY-77.

## 4. What `@poly/ledger` gives, and what the database already enforces

Exports (`packages/ledger/src/index.ts`): `postEntry(tx, {entityId, postingDate, description, sourceRef?, lines})`, `postEntries` (entity-ordered), `correctEntry`, `balances`, `formatJournalId`, `LedgerInputError` (codes incl. `unbalanced`, `too_few_lines`, `bad_date`), `LedgerRefused`, and from `custodial.ts` `createCustodialAccount`, `subAccountFor`, `createOtherAsset`, `custodialSummary`, `natureTotals`, `rollUp`. `sourceRef` is free text ≤ 200 (0033:29). `LineInput` has no category or tax-tag field, and `journal_line` has no such column (0033). Missing for this loop: a list of postable accounts, and "the locked-leg account of a custodial" (S5).

| Gate | Enforced in the tree today | Gap |
|---|---|---|
| G1 balanced, ≥ 2 lines | deferred `journal_entry_20_lines`, `journal_line_20_balanced` → `check_entry_balanced` (0034:241, 280-284); app check `validate` (index.ts:75) | none |
| G2 same entity | composite FKs `journal_line_account_fk`, `journal_line_entry_fk` (0033:82-83) | none; property test exists (`ledger-property.test.ts`) |
| G3 one date = bank date | nothing | app check; ARCH asks no DB check |
| G4 linked | nothing | draft ↔ entry ↔ raw status consistency |
| G5 custodial leg locked | nothing | Σ lines on the custodial's locked account = Σ consumed raw amounts, per custodial |
| G6 manager + date allowed | `journal_entry_stamp` (0034:145-187): marker, kind `session`, `has_role(manager)`, `posting_date_allowed`; RLS insert policies (0034:31,34); `journal_line_open_entry` | rule branch out of scope |

## 5. Standing guards this loop touches

- `layers.json`: posting L4, allow `db, import, ledger, securities`; web and worker both allow `posting`. No change needed unless posting gets a subpath.
- Journal-SQL lint (`layers.json` `journalSql`): tables `journal_entry, journal_line, entity_journal_counter`, allowed only in `packages/ledger/src/` and the ledger schema file; covers `apps/` fixtures too. Posting must go through `postEntry`. `tests/layers/journal-sql.test.ts`.
- Definers: `packages/db/sql/definers.json` (94 entries) checked both ways by `tests/db/pgtap.test.ts:22`; any new definer (D5's flip, G4/G5 triggers) gets an entry. `infra/postgres/gate-check.sql` pins `definers` (l.84-86), `app_execute` for poly_app (l.87-97) and `def137` (§18); a new function poly_app calls goes in `app_execute`.
- Grant pins: `tests/db/pgtap/02_rls_catalog.sql:46-53` and `11_poly_app_grants.sql:19-20, 52, 79-92, 154-156` (poly_app tables and columns; both say no status on raw_transaction); `tests/db/helpers/grants.ts` (91 quoted lines; every poly_worker / poly_operator / poly_govern privilege) changes if poly_worker gets a draft grant.
- Permission matrix (`packages/tenancy/permission-matrix.json`): rows naming the new tables are `read-books` (journal_entry, journal_line, ledger_account, custodial_account, **lot**, draft), `draft-write` (draft), `chart-rules-edit` (ledger_account, custodial_account, rule), `rule-auto-post-opt-in` (rule). All four have `probe: null`. A row activates when all its tables exist (`tests/db/matrix.test.ts:108-125`), and an active row with no probe fails "table landed without its matrix probe". So `draft-write`, `chart-rules-edit` and `rule-auto-post-opt-in` go red the moment the tables land; `read-books` stays inactive because `public.lot` does not exist, which leaves the viewer's draft read unprobed by the matrix. None of these rows names step-up, so the `fresh` pin (`matrix.test.ts:96-103`, exactly `[link-connection]`) is untouched. SECURITY §4.2.1 has no step-up on draft, post or rule rows (l.512-522).
- API: `apps/web/src/lib/api/registry.ts` (21 routes), `schemas.ts`, `registry.test.ts` (handler ↔ registry), `openapi-contract.test.ts`, generated `apps/web/openapi/openapi.json` (freshness pair).
- tests/config: neither `check-config.test.ts` nor `seceng-static.test.ts` names posting, import or ledger.
- `DB_AREAS` (`infra/ci/changes.mjs:23`): the ledger and import db files sit in the `tenancy` area, whose paths include `packages/ledger/`, `packages/import/`, the worker's `import-poll.ts`. `packages/posting/` is in no area and `apps/web/src/routes/transactions/` is in none (only `ops` catches it through its `apps/web/src/` pattern). New `tests/db/posting-*.test.ts` files need entries; `tests/ci/db-areas.test.ts` and `db-filter-imports.test.ts` check closure.
- Restore drill: `infra/backup/restore-lib.sh:270-272` `LEDGER_TABLES` / `LEDGER_TRIGGERS`. Not in POLY-191's `paths`; touching it runs the backup job (see §6).
- Purge: import tables have no poly_purge grants; ledger tables do (0034:48-53). D11.

## 6. Last full CI run against caps

Run 47649322712 (POLY-64 PR, 2026-12-06, success; the later runs skipped the heavy jobs). Job time / timeout:

| Job | Time | Timeout | Use |
|---|---|---|---|
| lint | 420 s | 600 s | **70%** (audit exemption guards 112 s, CI-scripts suite 134 s) |
| db | 493 s (battery step 445 s) | 900 s | 55% |
| e2e chromium-1 / -2 | step 213 s / 143 s | leg cap 600 s, warn 60%, fail 80% | 36% / 24% |
| e2e rate-limit | step 50 s | 600 s | 8% |
| unit | 87 s | 900 s | 10% |
| image | 409 s | 1200 s | 34% |
| backup | 890 s | 1200 s | **74%**, runs only if `infra/backup` changes |
| deploy-real | 747 s | 900 s | **83%** |
| provision | 361 s | 900 s | 40% |

`budgets.json` (`db` 100 s, `lint` 120 s) only warns and is already exceeded. A new migration runs every `tests/db` file; the db battery has headroom for roughly 60-90 s of new files (unmeasured). e2e has room for one new spec per leg. The tight jobs are deploy-real and lint, which this loop does not grow unless it adds a lint rule (D5 option b) or touches the image.

## 7. Decisions for the Principal (options, recommendation; not ruled)

- **D1. Does a rule set the account only?** (a) account only; (b) account + category. `journal_line` and `LineInput` have no category column, and the category model is POLY-65's, which this issue blocks. **Recommend (a):** a rule matches on payee (equals / contains, case-folded) and optionally the provider account, and sets the offset account. The draft records `rule_id` and whether the user overrode it; POLY-65 adds the category and tax tag to rule and line.
- **D2. Split (Flow A): in or filed?** (a) in; (b) filed. The draft's proposed lines are an array either way, and the G5 check handles any number of offset lines, so (b) needs no migration later. The cost of (a) is DESIGN's multi-row grid, its live total check and its e2e. Criteria do not name split; grouping (Flow B) is required by criterion 2. **Recommend (b),** filed as a UI-only follow-up, with the data shape ready for it.
- **D3. Who makes drafts?** (a) the worker, in the poll's `withSystem` transaction, calling a posting job unit after `ingest` (needs a poly_worker INSERT policy on `draft` scoped like K13, which widens K14's "nothing outside the import tables"); (b) an AFTER INSERT trigger on `raw_transaction`, a definer owned by a NOLOGIN role, so a draft exists exactly when its raw row does; (c) web, when a manager opens the screen (viewers then see raw rows with no draft). **Recommend (a)** with rule matching in TypeScript in posting, `UNIQUE (entity_id, raw_transaction_id)` + `ON CONFLICT DO NOTHING`, and the step scanning every `draft`-status raw row with no draft, so rows from before this loop get drafts on the next poll with no backfill. (b) is the fallback if seceng will not widen K14.
- **D4. Draft actor.** (a) actor_kind `system`, actor_id = the job's linker, forced from the marker; (b) no actor until a user edits. **Recommend (a)**, matching PRD l.164 ("each draft … actor").
- **D5. The raw status flip.** (a) poly_app gets `UPDATE (status)` on `raw_transaction` with a manager policy, plus a trigger allowing only `draft → posted` and only for a row a posted draft links; (b) no login role gets the grant: an AFTER UPDATE trigger on `draft` (definer, NOLOGIN owner) flips the raw row when the draft is set posted with an `entry_id`. **Recommend (b):** the two pgtap pins on raw status stay true, and G4's flip cannot be done without the link.
- **D6. Database backstops.** ARCH and SECURITY promise G4 and G5 at commit. (a) build G4 (check `posted ⇔ entry_id IS NOT NULL` on draft, raw status follows) and G5 (deferred trigger: per custodial touched, Σ lines on its locked account = Σ consumed raw amounts) as poly_journal-style definers; also check G3 (entry date = each consumed row's date) in the same deferred trigger, since it reads the same rows; (b) G4 and G5 only, G3 stays app-only as ARCH says; (c) app only, ARCH and SECURITY change. **Recommend (a).** Cost: one deferred trigger over the drafts of the entry (unmeasured, expected small).
- **D7. Offset accounts in this loop.** (a) any existing non-custodial account, seeded roots included, through a new `ledger.postableAccounts(tx, entityId)`; (b) also a minimal "new account" in the picker (POLY-65's chart editor, early); (c) seed a starter expense chart (changes `entity_91_seed_chart` and needs a backfill). **Recommend (a).** Note that the fake persona then books everything to `5 Expenses` or `4 Income` until POLY-65.
- **D8. Which rows can confirm.** (a) rows whose provider account maps to a checking, savings, brokerage (cash rows only) or credit-card custodial, USD only; an unmapped account, another type or another currency fails G5 with a message that says why; (b) wider. **Recommend (a)**, with a new `ledger.lockedLegAccount(tx, custodialId)` returning the cash sub-account or the card's liability account.
- **D9. Transactions tabs.** (a) Pending + import status only; (b) also Posted (PostedJournal, a new ledger read); Exceptions is M3 either way. **Recommend (a)**, Posted filed (or folded into POLY-65's register work). Final call follows the drawn screens.
- **D10. Permission matrix.** Three rows go red when the tables land (§5). (a) add probes to `draft-write` and `chart-rules-edit`; give `rule-auto-post-opt-in` a `requires` naming the future opt-in function so it stays inactive while auto-post is unbuilt; add a `read-drafts` row (viewer allow, draft table only, probed) because `read-books` stays inactive until `lot` exists; (b) land `auto_post` columns now and probe all four. **Recommend (a).** seceng's call on the matrix text.
- **D11. Purge.** (a) follow the ledger: poly_purge grants and the tombstone exception on `draft`, `rule` and the raw freeze now (also fixes C3); (b) follow POLY-64: nothing now, POLY-114 does all import and posting tables. **Recommend (b)**, with a comment on POLY-114 naming C3 and the two new tables.
- **D12. Restore drill triggers (deferred here by POLY-64).** (a) add the raw freeze and the new posted-draft triggers to `LEDGER_TRIGGERS` in this loop, adding `infra/backup/restore-lib.sh` to `paths` and accepting a backup-job run (890 s of 1200 s); (b) file to POLY-109, which touches the drill next. **Recommend (b).**
- **D13. Posted draft freeze.** ARCH is silent (S3). **Recommend** a BEFORE UPDATE OR DELETE trigger on a posted draft, the same shape as `refuse_posted_raw`, ENABLE ALWAYS. Not a Principal question unless seceng disagrees; listed for completeness.

## 8. Who builds what (first cut)

**backend-lead**
- `packages/db/migrations/0039_posting_tables.sql`, `0040_posting_rules.sql`, `packages/db/migrations/meta/*`, `packages/db/src/schema/posting.ts`, `packages/db/src/schema/index.ts`
- `packages/db/sql/definers.json`, `infra/postgres/gate-check.sql`
- `packages/posting/src/{index,drafts,rules,gates,confirm}.ts` + co-located `*.test.ts`, `packages/posting/package.json`
- `packages/ledger/src/index.ts` or `custodial.ts` (`postableAccounts`, `lockedLegAccount`) + tests
- `apps/worker/src/jobs/import-poll.ts` (+ `import-poll.test.ts`) if D3(a)
- `apps/web/src/routes/api/v1/entities/[id]/drafts/+server.ts`, `…/drafts/confirm/+server.ts`, `…/drafts/[draft]/+server.ts` (override), `…/rules/+server.ts`; `apps/web/src/lib/api/registry.ts`, `schemas.ts`, `apps/web/openapi/openapi.json`
- `infra/ci/changes.mjs` (DB_AREAS: posting db files, `packages/posting/`, `apps/web/src/routes/transactions/`)

**frontend-lead**
- `apps/web/src/routes/transactions/+page.server.ts`, `+page.svelte`, `page.server.test.ts`, `page.ssr.test.ts`
- `apps/web/src/lib/transactions/*` (pending list, entry modal, rule chip) and any shared pieces under `packages/ui/src/`
- `apps/web/tests/e2e/transactions.spec.ts`, `transactions-fixtures.ts`, `expected-waits.json` if it waits

**qa-engineer**
- `tests/db/posting-tables.test.ts`, `posting-gates.test.ts`, `posting-confirm.test.ts`, `posting-drafts.test.ts` (idempotence, worker step), `posting-api.test.ts`; `tests/db/helpers/posting.ts`
- `tests/db/pgtap/02_rls_catalog.sql`, `11_poly_app_grants.sql`, `14_import.sql` (pins that move), `tests/db/helpers/grants.ts` (if poly_worker gains a grant), `tests/db/tenancy.test.ts` (cross-tenant rows for the new tables), `tests/db/matrix.test.ts` only if a pin moves
- red e2e for the frontend spec, if qa writes it

**architect** (POLY-191c): `packages/tenancy/permission-matrix.json` (D10, with seceng), `docs/ARCH/**`, the ruling and reviews.

Outside the issue's `paths` today: `infra/backup/**` (only if D12(a)). Everything else above is inside `packages/**`, `apps/**`, `tests/**`, `infra/ci/**`, `infra/postgres/gate-check.sql`.
