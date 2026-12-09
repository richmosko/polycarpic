# POLY-110 inventory (architect)

Read against the tree at `9d169d6e` (branch `feature/poly-110-export-ledger-fingerprint`). Counts are from the files named, not from memory. This is the inventory only; the ruling follows the design and seceng's conditions.

## 1. Acceptance criteria against the tree

| # | Criterion | State | Files that bear on it |
|---|---|---|---|
| 1 | Fingerprint on the page and in the file; empty entity says so | **open** (the head read exists, nothing uses it) | `packages/ledger/src/chain.ts` (`head()` returns `null` for no posted entry or no visibility); DESIGN `styled-screens/settings.html` lines 85–89 (receipt), 209–213 (empty-entity receipt) |
| 2 | Re-check an export against a later ledger | **open** | `packages/ledger/chain/verify-v1.sql`, `ENCODING.md`; `app.verify_chain(uuid)` (0042 line 121) is executable by `poly_worker` only and returns `(verdict, journal_number, entries)`, no hash |
| 3 | Export needs step-up | **part-met** (mechanism exists, no export route) | `app.step_up_fresh()` (0013 line 112), `packages/auth/src/recent-auth.ts`, `reauth.ts`; precedent of a definer checking it in-DB: `app.mint_job_grant` (0038 line 271); client re-try pattern `apps/web/src/lib/entities/api.ts:38`, `ConfirmDialog.svelte` |
| 4 | Covers every purgeable table (catalog-derived) plus attachments | **open**; no list, no attachment table | migrations 0011, 0016, 0034, 0036, 0042 (the `poly_purge` grants, §4 below) |
| 5 | `export.completed` carries SHA-256, snapshot marker, head | **open** | `audit_event` (0002); INSERT policies only `TO poly_govern` (0003 line 289) and `TO poly_verify` (0042 line 94); `poly_app` holds no INSERT |
| 6 | Test: export head equals the verifier's | **open** | `tests/db/helpers/chain-encoder.ts` (independent encoder, test-only), `tests/db/ledger-chain-verify.test.ts` |

## 2. What exists to build on

- **Chain** (POLY-109): `journal_chain` (0041; `entity_id, journal_number, entry_id, prev_hash, entry_hash, alg_version`), counter columns `head_number`, `head_hash` (0041). `poly_app` reads both through tenant RLS (0042 line 10, policy `journal_chain_select`; ARCH §3.2.9 "viewer and up, for the export head"). `head(tx, entityId)` → `{journalNumber (text), entryHash (64 hex), algVersion}` or `null`. Seed and link: `ENCODING.md` lines 30–33. Verifier SQL is one SELECT over `$1`, returns no hash. `fields-v1.json`, `vectors.json` (1532 lines) pin the encoding.
- **Step-up**: `app.step_up_fresh()` reads the marker's session, 5 minutes by DB clock; `requireRecentAuth()` throws `step_up_required` (403). Migration 0019 is the challenge/complete path. `route-policy.ts` covers `/api/auth/*` only, not app routes.
- **Per-entity lock** (0043): `app.seat_locked` inside `has_role` / `visible_entities`; a locked owner sees nothing, so an export run under the session's RLS inherits the lock with no extra code.
- **Audit events**: `audit_event(id, created_at, entity_id, actor_user_id, actor, kind, subject_user_id, payload jsonb)`, append-only trigger, no-truncate trigger. Select policy for `poly_app` replaced in 0043 line 401 (owners, and the actor). Writers are definers only.
- **Permission matrix**: `packages/tenancy/permission-matrix.json` row `export-books` (line 668): owner allow, `db: false`, `probe: null`, "step-up". Row `purge-books` likewise `db: false`.
- **Job runner**: `packages/db/src/jobs.ts` (82 lines) is `confined` to three worker files; no export job, and C-51 forbids a persisted file unless async (none proposed).
- **`poly_purge`**: exists (`packages/db/sql/roles.sql` line 19), NOLOGIN, member of nothing login. It already holds SELECT+DELETE with role-targeted DELETE policies on 6 entity-scoped tables (§4) and on 3 non-entity housekeeping tables (`app.tx_identity`, `app.sign_in_record`, `app.mail_outbox`). No `app.purge_entity` exists.

## 3. What ARCH, SECURITY and PRD already say, and where they disagree

ARCH §3.4 guards 3–4 (lines 798–799): "An `export.completed` audit event for this entity, by this user, within 24 hours, carrying a SHA-256." / "No tenant write to the entity since the export's snapshot marker. The entity row is locked `FOR UPDATE`." Guard 8 (line 803): the purgeable list is catalog-derived; `entity` never in it "because it has no purge DELETE policy".
ARCH §2.4 (line 187): "`ExportReceipt` (time, who, file name, SHA-256, and the chain head `{journal_number, entry_hash, alg_version}`, null for an entity with no posted entry; §3.2.9) → ledger". Line 204: Export this entity, owner only, step-up.
ARCH §3.2.9 (line 625): receipt shows `JE-000214` and a short hash, full hash behind Copy; null head says so.

Disagreements:
- **D1 Purgeable list vs PRD content.** The only derivation ARCH implies (has a `poly_purge` DELETE policy) yields today `journal_entry, journal_line, entity_journal_counter, ledger_account, custodial_account, journal_chain`. PRD §5 line 159 requires raw imports in the export and line 162 requires drafts and raw imports in the purge; `raw_transaction`, `raw_transaction_payload`, `import_batch`, `provider_*`, `draft`, `draft_line`, `rule` have no purge policy. So "every purgeable table" today is narrower than PRD's export. AC4 and PRD cannot both be met by that derivation until POLY-114 adds the policies.
- **D2 Snapshot marker undefined.** ARCH and SECURITY §4.5 (line 768) both name it; neither defines it; nothing in the tree records a per-entity last write.
- **D3 Verifier returns no hash.** AC6, ARCH test list (line 628) and SECURITY C-24 tests (line 1290) say "the export's head equals the verifier's", but `verify_chain` returns only a verdict, a number and a count.
- **D4 `entity.purged` payload.** ARCH guard 5 (line 800) records "the final chain head"; SECURITY §4.5 (line 769) lists "actor, entity id and name, the export event, per-table row counts and timestamps", no head. (POLY-114's, noted for seceng.)
- **D5 Rate limit.** SECURITY C-51 (line 1316): "streamed, never persisted … Owner only, with step-up; audited with a SHA-256; rate-limited." ARCH specifies no export rate limit and INFRA sets no number.
- **D6 SHA-256 in a stream.** C-51 wants streaming; guard 3 wants the SHA-256 in the event. The hash is known only after the last byte, so the event is written at stream end; a dropped download may leave no event (and so no purge right) or an event for a file nobody kept. Not addressed anywhere.
- **D7 CSV injection.** T-55 / C-41 apply only if the format is CSV; C-41 as written covers HTML sinks, not cell prefixes.
- **D8 Empty-entity copy.** DESIGN line 213 says the file "holds the entity's accounts and settings"; PRD line 159 says "all accounts, journal entries, lots, raw imports, attachments". Consistent only if raw imports are empty too; an entity with imports but no posted entry is a third state not drawn.
- **D9 Lots.** PRD line 159 lists lots; no `lot` table exists (the matrix names `public.lot` in `read-books`). Covered by the catalog rule once it arrives.
- **D10 SECURITY R-1** (line 1714) and C-24 (lines 1273, 1275) still read "none leaves the box until the export (POLY-110)". They become true only when the receipt shows the head to the owner; the doc owners restate them at the doc stage.

## 4. Entity-scoped tables today, and a derivation

From `meta/0043_snapshot.json` plus the raw-SQL `app.*` tables: **19 tables carry `entity_id`** (`app.chain_backfill` was dropped in 0042 line 506; `app.tx_identity` has `job_entity_id`, not `entity_id`).

| Table | `poly_purge` DELETE today | Export candidate | Note |
|---|---|---|---|
| journal_entry, journal_line, journal_chain, entity_journal_counter, ledger_account, custodial_account | yes (6) | yes | the books |
| raw_transaction, raw_transaction_payload, import_batch, provider_account, provider_connection | no | yes (PRD "raw imports") | `provider_connection.ciphertext/enc/key_id` not granted to `poly_app` (0038 line 53) |
| draft, draft_line, rule | no | yes (PRD purge lists drafts) | |
| app.job_grant | no | **never** | sealed grant; no login role holds any privilege |
| audit_event | no (survives purge by design) | open | owner-readable; the export's own history |
| membership, invitation, notification | no | open | people, not books; invitation holds `token_hash` |

Derivation that covers a later table with no edit here: read `pg_class`/`pg_attribute` for every relation in `public` and `app` with RLS enabled and a column named `entity_id`, minus a short committed **exclusion list** (non-book tables, each with a reason), and export **only the columns `poly_app` holds SELECT on** (`has_column_privilege('poly_app', …)`), under the owner's own RLS. A new table is then exported by default (fail-open towards completeness, fail-closed towards secrets, since sealed columns are never granted to `poly_app`). A test holds the derived set equal to the catalog both ways, as `tests/db/matrix.test.ts` does for relations. The purge's list (POLY-114) is the same query; whether it is "RLS + `entity_id` minus exclusions" or "has a `poly_purge` DELETE policy" is the open point D1. Attachments (POLY-195, ARCH §3.5 cond. 2: `attachment`, `entry_attachment` carry `entity_id`; `attachment_blob` is 1:1 and needs `entity_id` too, or a join rule) fall in automatically only if `attachment_blob` carries `entity_id`.

## 5. Standing guards a build here meets

- **Layers** `layers.json`: `ledger` layer 3 allows `db, tenancy`; `web` may import `ledger`; **`worker` may not import `ledger`** (a CLI re-check in the worker needs a layers edit). `journalSql` confines SQL naming `journal_entry`, `journal_line`, `entity_journal_counter` to `packages/ledger/src/` (rule `poly/journal-sql-in-ledger`, `eslint.config.js` line 18; `scripts/layers/sql-text.mjs`; tests `tests/layers/journal-sql.test.ts`, `sql-lexer.test.ts`). `reservedLiterals`/`confined` pin definer names to files: a new definer called from TS gets an entry. `serverOnly` (posting). Checks: `scripts/layers/check.mjs`, `tests/layers/*.test.ts` (14 files).
- **Definers**: `packages/db/sql/definers.json` (owner + execute list), read by `tests/db/helpers/definers.ts`, `tests/db/pgtap.test.ts`, `auth-service-grants.test.ts` and 6 more; `infra/postgres/gate-check.sql` (311 lines) lists definers with owner and grantee (lines 59–106) and the definer-owner roles (line 112). A new definer touches both.
- **Matrix**: `tests/db/matrix.test.ts` pins "exactly the fifteen rows … are active" (line 35), "active rows carrying a fresh probe are exactly [link-connection]" (line 99), and reverse coverage of every relation (line 49). Making `export-books` `db: true` with a fresh probe turns both pins.
- **Console**: `poly/no-console` (`eslint.config.js` line 28). **HTML sinks**: `poly/no-html-sink` (C-41). **Set-cookie**: `apps/web/src/hooks.server.*.test.ts`, `tests/db/web-server.test.ts`. **Web boundary**: `apps/web/src/web-boundary.test.ts` (no server file names `/api/auth`). **API registry**: `apps/web/src/lib/api/registry.test.ts` (every `/api/v1` route registered, `openapi.json` equals it), `openapi-contract.test.ts`, `schemas.ts` (refusal codes; `step_up_required` at line 158). **Locked routes**: `tests/db/locked-routes.test.ts` walks every route file (line 19) and every `entities/[id]` method from the manifest (line 150): a new route joins it automatically.
- **Tokens**: `apps/web/src/tokens.test.ts`. **Vocabulary**: `apps/web/src/vocabulary-source.test.ts`. **Bidi**: `infra/ci/check-bidi.mjs`, `tests/ci/check-bidi.test.ts`. **Scanners**: gitleaks (ci.yml line 182), `pnpm audit` + `tests/ci/audit-exemption.test.ts`, Trivy (`infra/ci/install-trivy.sh`, image job), `infra/ci/check-pins.mjs`.
- **DB areas**: `tests/ci/db-areas.test.ts` (a new `tests/db` file needs a `DB_AREAS` entry). Migrations: `packages/db/scripts/check-migrations.ts`, `tests/db/ledger-migration.test.ts` pattern.
- Tests naming the touched packages (excluding fixtures): ledger — `tests/db/ledger-*.test.ts` (chain, chain-text, property, bounds, posting), `posting-list`, `posting-gates-db`, `custodial-service`, `helpers/chain-encoder.ts`, `helpers/posting.ts`; tenancy — `tests/db/matrix.test.ts`, `tenancy.test.ts`, `per-entity-lock.test.ts`, `step-up-reauth.test.ts`, `helpers/matrix.ts`; routes — `tests/db/locked-routes.test.ts`, `custodial-api.test.ts`, `offers-api.test.ts`, `posting-list.test.ts`, `helpers/web-api.ts`, `tests/layers/poly-191-server-only.test.ts`.

## 6. Open points for the ruling (current lean; needs-from in brackets)

1. **Later tables, attachments** — (a) `poly_purge`-policy list; (b) RLS + `entity_id` minus a committed exclusion list, columns by `poly_app` grant. Lean **(b)**, with POLY-114 adopting the same query; attachments covered once `attachment_blob` carries `entity_id` (a note to POLY-195). [lead: D1 is a scope question]
2. **Format and streaming** — (a) one ZIP of per-table CSV + `manifest.json`; (b) one JSON Lines file, a header line with the head, one line per row; (c) SQLite. Lean **(b)**: open, streamable, no zip dependency, no formula injection surface (D7); manifest carries table list, row counts, head, alg_version. Streamed inside one `REPEATABLE READ` transaction on the owner's session, hashed as it goes. [designer: file name and the "open format" claim]
3. **Re-check** — (a) page upload; (b) CLI; (c) both. Lean **(a) page**, reading the header line only (`entity_id, journal_number, entry_hash, alg_version`): a new definer owned by `poly_verify` returns whether the chain recomputed from the seed through that number ends in that hash and is unbroken, nothing else. The file is never parsed beyond the header and never stored. A CLI would need `worker → ledger` in layers (§5). [designer; seceng]
4. **Snapshot marker** — (a) `pg_current_snapshot()` stored in the event, guard 4 checks no row of any listed table for the entity has an `xmin` outside it (catches inserts and updates, not deletes; PG 17.12); (b) a per-entity write sequence bumped by a trigger on every listed table (needs a trigger per table, so not catalog-free); (c) counter `last_number` only (misses drafts, rules, imports). Lean **(a)** (unmeasured: xid comparison across freeze must be shown). [seceng]
5. **R-1, head off the box** — the head is in the file, on the page with Copy, and in the event; R-1 is met by the owner holding the file. Lean: also put the head in the email to owners that every export sends (if seceng requires a notice), so a second copy leaves the box without the owner acting. [seceng; lead if it adds mail]
6. **(new) Event at stream end (D6)** — write `export.completed` in the same transaction after the last byte, through a new `poly_govern`-owned definer that checks `has_role(owner)` and `step_up_fresh()` itself; a dropped stream rolls back and records nothing. Step-up is checked at the start (route) and at the end (definer). [seceng]
7. **(new) Receipt storage** — no new table: the receipt DTO is the latest `export.completed` event, which owners already read. Avoids a matrix row and a purge exception. Lean yes.
8. **(new) Matrix row** — `export-books` becomes `db: true` with a probe naming the definer, turning pins at `matrix.test.ts` lines 35 and 99. Needs seceng's word (a guard changing). [seceng]
9. **(new) Test of AC6 (D3)** — compare the export's head to `verify_chain`'s pass at the same number and to `chain-encoder.ts`'s recomputed hash. 
10. **(new) Own-personal-data export** (PRD line 159, first half) — different code path (user rows, not an entity's tables); out unless the lead says otherwise.
11. **(new) Rate limit (D5)** — none exists for app routes beyond INFRA's sync floor; lean one export per entity per minute in the definer, unmeasured. [seceng]

**Size.** Packages: `ledger` (export stream, head, re-check call), `db` (1–2 migrations: the event definer, the re-check definer, grants; `definers.json`), `tenancy` (matrix row), `apps/web` (settings export card, receipt, re-check upload, one `/api/v1` route + registry), tests under `tests/db`. Migrations: **1** (two if the snapshot check is split out). Builders: backend-lead (migration, ledger export, route), frontend-lead (settings card, step-up hand-off, receipt, re-check), qa (seam and red tests). Not devops unless CI caps below bind.

## 7. CI headroom

Run 48112406757 (POLY-166's last green PR run, head `c3b24420`) skipped `lint`, `unit`, `db`, `e2e`; the last run that ran them is **48109229417** (head `51b1abae`, green):

| Job / step | Took | Cap | Share |
|---|---|---|---|
| db (job) | 660 s | 900 s (`timeout-minutes: 15`) | 73% |
| db: DB battery step | 606 s | inside the job cap | — |
| lint (job) | 442 s | 600 s | 74% |
| e2e chromium-1 e2e step | 246 s | 600 s leg cap, fail at 80% (`budgets.json` `e2eLeg`) | 41% |
| unit (job) | 73 s | — | — |

The db job has about 240 s of room; this loop adds one migration and likely 2–3 db test files. Lean: devops-engineer is not needed from the start; qa reports the battery delta at the red gate, and devops joins if the db job passes 80% (720 s).
