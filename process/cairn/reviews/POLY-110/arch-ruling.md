# POLY-110 ruling (architect, POLY-110c)

**Inputs:**
- inventory 109380ca;
- seceng's conditions S1–S31, with Addenda A (441777da) and B (5ea22d02), which hold where they differ;
- seceng's Addendum C (4cc8e413), C1–C5, and its amendment to A8 (`recheck-books` active, relayed by the lead; seceng records it at its ruling review);
- the lead's decisions at b2c4317b and 9eb6a881, and the lead's design picks;
- the design at **2ff3427d**: `docs/DESIGN/styled-screens/export.html`, whose 24 states are listed by URL hash in `js/export.js`; `export-email.html`; DESIGN flow 5.18; and `design-notes.md`.

A claim tagged **(unmeasured)** names the test that measures it, and does not gate the build until it has been measured.

## R1 What ships
- An entity owner exports one entity's books as one JSON Lines file, by `POST`, after an MFA step-up.
- The chain head appears in three places: in the file, on the page, and in an email to every owner, the exporter included (A4).
- An owner-only re-check, with no step-up, compares an export's header with the current ledger. It recomputes the ledger's chain.
- The receipt is the `export.completed` audit event (A6).

**Out:**
- own-personal-data export;
- the off-box verifier tool (POLY-189);
- browser-side file hashing (POLY-189);
- the operator alert;
- async export;
- the purge (POLY-114).

## R2 The file (format_version 1)
- **Name:** `polycarpic-<entity uuid>-<YYYYMMDDTHHMMSSZ>.jsonl`, the design's form (e.g. `polycarpic-0c9d4a77-8e21-4b6c-a3f0-52d19e7c4b08-20261208T220311Z.jsonl`, 70 characters). It matches S10's pattern. It uses the full UUID: the name is the only label a file carries on the owner's disk, and a prefix can collide.
- **Encoding:** `Content-Type: application/x-ndjson`, with `Content-Length`. UTF-8, LF line ends, no BOM. There is no CSV, so S9 does not apply (A10).
- **Line 1, the header (at most 4 KiB):**
  `{"format":"polycarpic.export","format_version":1,"entity":{"id","type","name"},"exported_at","marker":"<seq as text>","head":{"journal_number","entry_hash","alg_version"}|null,"head_reason":null|"no_posted_entries","tables":[…emit order],"counts":{"<schema.table>":n,…},"rows":N}`.
  - The counts are known before the first byte, because the file is built before it is sent (R6).
  - So the page can show "records n of N" (design point 3).
- **Why the header line carries `entity.name`** (for seceng's review; S8 lists the id only):
  - The file is the owner's own record, kept off the box, and the name is what tells two exports apart when read later without the app.
  - The name is data every member of the entity already reads, and A4/C1 already sends it to every owner in the email.
  - S10 keeps it out of the **file name** because a file name is a header value and a filesystem path (CR/LF, quotes, bidi). Inside the file it is a JSON string, escaped by the encoder, and never rendered as HTML.
  - If seceng rules it out, the header drops `entity.name` and nothing else changes: no chained field depends on it.
- **Then, per table in `tables` order:**
  - one line `{"table":"<schema.table>","columns":[…]}`;
  - one line `{"t":"<schema.table>","r":[…]}` per row.
  - There is no trailer.
- **Values:**
  - Every value is a JSON string or null.
  - `raw_transaction_payload.payload` is emitted as the JSON value as stored.
  - The chained columns of `journal_entry` and `journal_line` are emitted in `ENCODING.md`'s text forms, in `fields-v1.json` order, using `verify-v1.sql`'s field expressions. That is what lets the rows recompute the head (S8, S22(2), A10).
  - Every other column is emitted in its Postgres text form, under `SET LOCAL TimeZone='UTC'`, `DateStyle='ISO, YMD'`, `IntervalStyle='postgres'` and `bytea_output='hex'`.
  - Rows are in primary-key order. Journal rows are ordered by `journal_number`, then by `line_no, id`.
- **SHA-256:** covers every byte of the file, and is never inside it.

## R3 Tables and columns (D1: S24, S25, A1, A2, B4)
- **Derivation:**
  - One function, `exportTables(tx)` in `@poly/ledger`.
  - It takes every relation of `relkind` `r` or `p` in schemas `public` and `app` that has a column named `entity_id`, with no RLS filter (A1).
  - It then subtracts the export's exclusion list.
  - The purge (POLY-114) shares the derivation but has its own exclusion list. A test pins the difference between the two lists (A1).
- **`packages/ledger/export/lists.json`** has three parts.
  - `excludedTables`: exactly six entries, each with its reason. Any other entry needs seceng's written ruling.
    - `public.audit_event`: it survives the purge, it names other members, and receipts are read in-app.
    - `public.membership`: people, not books.
    - `public.invitation`: third-party email addresses.
    - `public.notification`: per-recipient rows, so the file would hold a partial table (S26).
    - `app.job_grant`: a sealed grant.
    - `app.entity_write_seq`: guard 4's own counter (B4).
  - `neverExport`: columns, each with its reason. It is empty today, because the sealed `provider_connection` columns are not granted to `poly_app` and so count as not-granted.
  - `exported`: the pinned `table → columns` snapshot that the test reads.
- **Columns at run time:** those `poly_app` holds SELECT on (`has_column_privilege`), minus `neverExport` (A1).
- **Counts against the catalog:**
  - at 0043, 19 tables carry `entity_id`;
  - at 0044, 20 do (`app.entity_write_seq` is added);
  - 20 − 6 = **14 exported**: `journal_entry`, `journal_line`, `journal_chain`, `entity_journal_counter`, `ledger_account`, `custodial_account`, `raw_transaction`, `raw_transaction_payload`, `import_batch`, `provider_account`, `provider_connection`, `draft`, `draft_line`, `rule`.
- **Test: `tests/db/export-lists.test.ts`.**
  - Tables equal the catalog both ways: exported ∪ excluded.
  - Columns per exported table equal the catalog both ways: exported ∪ `neverExport` ∪ not-granted. So a column newly granted to `poly_app` fails the test until it is placed.
  - Inversion canary: a table with `entity_id` and no RLS, created in a rolled-back transaction, is picked up.
  - The difference from the purge's list is pinned (A1).
- **A later table** (POLY-195's attachment tables) is read at run time with no code edit. CI fails until it is placed in `lists.json` and given its trigger (R4).

## R4 Snapshot marker: the per-entity write sequence (A3, B4)
- **Table:** `app.entity_write_seq(entity_id uuid PRIMARY KEY REFERENCES entity, seq bigint NOT NULL DEFAULT 0)`, owned by `poly_owner`, with RLS forced.
  - A row is created by an `AFTER INSERT` trigger on `entity`, as for `entity_journal_counter`.
  - 0044 backfills a row at 0 for every existing entity.
- **Bump:**
  - One trigger per exported table: `<table>_95_write_seq`, `AFTER INSERT OR UPDATE OR DELETE … FOR EACH STATEMENT REFERENCING OLD TABLE AS o NEW TABLE AS n`, set `ENABLE ALWAYS`.
  - It runs the definer `app.bump_write_seq()`, owned by `poly_journal` (which already owns the ledger's write triggers), with `search_path=''`, executable by no login role.
  - The definer takes the distinct `entity_id`s of `o ∪ n`, locks those rows in ascending `entity_id` (`SELECT … ORDER BY entity_id FOR UPDATE`), and sets `seq = seq + 1`.
- **It is the only writer.** Grants:
  - `poly_journal`: SELECT and UPDATE(seq);
  - `poly_govern`: SELECT;
  - `poly_purge`: SELECT and DELETE;
  - nothing else.
  - Test (B4): `poly_app`, `poly_worker` and `poly_govern` are each refused INSERT, UPDATE and DELETE.
- **Marker:** `begin_export` reads `seq` in the export's REPEATABLE READ snapshot and stores it.
- **Guard 4 (POLY-114):** under the entity's `FOR UPDATE` lock, the current `seq` equals the marker.
  - A write in flight at the export that commits later changes `seq`, so the purge is refused.
  - A delete bumps the sequence too.
  - A subtransaction writes under its parent and aborts with it.
- **TRUNCATE (C4):**
  - Statement triggers with transition tables do not see TRUNCATE.
  - All 14 exported tables already carry a refusing `BEFORE TRUNCATE` trigger (`app.refuse_truncate()`), and no role holds a TRUNCATE grant on them (read from 0034–0040 and 0042).
  - The catalog test asserts both, for every table in the derived list **and** for `app.entity_write_seq`: no role but `poly_owner` and the superuser holds TRUNCATE (C4). Red first: grant TRUNCATE on one exported table to `poly_app`.
  - Red test: a TRUNCATE on an exported table is refused, as `poly_app` and as `poly_owner`.
- **Restore (C5):**
  - The sequence is data, so a dump and its restore carry it together with the marker.
  - A logical restore cannot lower `seq`. Depending on load order it either keeps the old value or raises it, because the ALWAYS bumps fire during the load. A raised value refuses the purge, which fails closed: the owner exports again.
  - A base-plus-WAL restore keeps it exactly.
  - Test (C5, one of two): either dump, restore, write and run guard 4's comparison in qa's container slot; or show that the drill's restored copy holds sequence rows equal to the source's. qa picks whichever its harness makes cheaper.
- **The export's own writes:**
  - one `audit_event` row; that table is excluded, so it carries no trigger;
  - one `app.mail_outbox` row per owner; `mail_outbox` has no `entity_id`, so it is never derived and carries no trigger.
  - So the export bumps nothing. B4's test exports, then at once checks guard 4's equality, which passes.
- **Catalog test (B4):** the set of tables carrying `_95_write_seq` equals the derived export list, both ways.
- **Drill:**
  - The 14 new `ENABLE ALWAYS` triggers join `LEDGER_TRIGGERS` in `infra/backup/restore-lib.sh`.
  - `tests/db/drill-trigger-list.test.ts` holds that list equal to the catalog, with no exclusions.
- **Cost (unmeasured):**
  - Writers on one entity now serialize from their first write to commit. Posting against posting already does, on the counter.
  - The new waits: a draft save, a rule edit or a posting behind an in-flight import batch on the same entity.
  - Reasoned bound: one import transaction's length, at one to three writers per entity.
  - qa measures it at the red gate: an import batch and a posting on one entity at the same time, reporting the posting's added wait against main, plus the `posting-bulk.test.ts` delta.
  - The form does not change on this number (lead).
- **Deadlock:**
  - One statement never deadlocks itself, because of the ascending lock order.
  - Across statements, a deadlock needs two transactions writing two entities in opposite orders. `postEntries()`, the only writer that touches several entities, already goes in ascending order.

## R5 Database objects: migration 0044, one file
1. **The R4 objects:** `app.entity_write_seq`, the entity trigger, the backfill, `app.bump_write_seq()` and the 14 triggers.
2. **`app.export_begun(xid xid8 PRIMARY KEY, user_id uuid, entity_id uuid, marker bigint, head jsonb)`.** Only `poly_govern` holds any privilege on it, after `app.step_up_pending` (A5).
3. **`app.begin_export(p_entity uuid) RETURNS TABLE (marker text, journal_number text, entry_hash text, alg_version smallint)`**, owned by `poly_govern`, with `search_path=''`. EXECUTE is granted to `poly_app`.
   - It runs S1's order exactly, and reads nothing before step 2:
     1. `seat_locked` → `not_found` / `P0001`;
     2. `NOT recent_auth_ok()` → `step_up_required` / `42501`;
     3. not an owner → `not_found` / `P0001`.
   - Then it refuses:
     - a transaction not in REPEATABLE READ or SERIALIZABLE → `export_needs_snapshot` / `42501`;
     - an entity whose `pg_try_advisory_xact_lock` is taken → `export_in_progress` / `55P03` (A7);
     - a second begin in the same transaction → `export_begun` / `42501`.
   - It reads the marker, and the head through column grants plus `poly_govern`-targeted select policies on `entity_journal_counter (entity_id, head_number)` and `journal_chain (entity_id, journal_number, entry_hash, alg_version)`. It then inserts the `export_begun` row.
   - Step-up is checked here only (A5).
4. **`app.complete_export(p_entity uuid, p_sha256 text, p_bytes bigint) RETURNS uuid`**, owned by `poly_govern`.
   - It requires the `export_begun` row for `pg_current_xact_id()`, this user and this entity, and consumes it. Otherwise `export_not_begun` / `42501` (S15).
   - `p_sha256` must match `^[0-9a-f]{64}$`, and `p_bytes` must be greater than 0.
   - It inserts the `export.completed` event: `actor_user_id = app.current_user_id()`, payload `{sha256, bytes, format_version, marker, head}`. That is S14 without counts (C2).
   - It inserts one `app.mail_outbox` row per owner, the exporter included (A4), kind `export_completed`. `user_id` is the recipient. The payload is `{event_id, exporter_user_id, at, entity_name, head|null, sha256}`. It carries **no exporter name** (C1).
   - It is the only function body containing the literal `export.completed` (S17 catalog test).
5. **`app.recheck_export(p_entity uuid, p_number bigint, p_hash text) RETURNS TABLE (result text, journal_number bigint, code text)`**, owned by `poly_verify`. EXECUTE is granted to `poly_app`.
   - Order: lock → `not_found`; not an owner → `not_found`. There is no step-up (O5, A9).
   - It embeds `verify-v1.sql` byte for byte. The test that pins `verify_chain`'s embedding covers this function too.
   - Results (S21):
     - `p_number` null → `no_head`;
     - a verifier finding of rank 1–7 at or below `p_number` → `changed`, with that number and the code;
     - `p_number` above the link count → `not_reached`;
     - otherwise, the stored hash at `p_number` is compared with `p_hash`: equal → `unchanged`, different → `changed` with `head_differs`.
   - Why this is a recompute: with no break at or below n, the stored hash at n *is* the recomputed hash at n. A full rewrite therefore answers `head_differs`.
   - A `head_mismatch` at the tip, or a break after n, does not change the answer through n. The weekly verifier reports those.
   - It writes nothing.
   - It needs EXECUTE on `app.seat_locked(uuid,uuid)` and `app.member_role` for `poly_verify`, granted by name if not already held.
6. **Registrations:**
   - six definers in `packages/db/sql/definers.json`: `bump_write_seq`, `begin_export`, `complete_export`, `recheck_export`, `export_mail_actor` (R8a), and the entity-row trigger function;
   - the same six, by name, in `infra/postgres/gate-check.sql`'s lists (A8: by name only);
   - `permission-matrix.json`:
     - `export-books` becomes `db: true`, with a probe on `begin_export`: viewer and manager get `not_found` / `P0001`, a not-stepped-up owner gets `step_up_required` / `42501`, and a stepped-up owner is allowed. Its note loses the history clause (S3, A8);
     - a new row, `recheck-books`: owner allow, viewer and manager deny, `db: true`, with a probe on `recheck_export`. The probe asserts viewer and manager are refused with `not_found`/`P0001`; a locked owner is refused with `not_found`/`P0001`; and an owner with **no** step-up stamp is allowed (red first: the definer calls `recent_auth_ok()`);
   - `tests/db/matrix.test.ts`, A8 as amended, and nothing else:
     - line 35: the active-row count rises by exactly two, from fifteen to seventeen, naming `export-books` and `recheck-books`;
     - line 99: the fresh-probe list is exactly `[link-connection, export-books]`.

## R6 The export request
- **Route:** `POST /api/v1/entities/[id]/export`; `GET` answers `405` (S10).
  - It is registered in `registry.ts` and `openapi.json`.
  - Rate actions (A7): `export` at 2 per account and 6 per address per minute; `export_recheck` at 10 and 30.
  - **At most 2 exports at once per web process** (C3.3, unmeasured). A third gets `429 too_many`, with nothing begun.
  - `55P03` maps to `429 too_many`.
- **Transaction:**
  - `withSession` gains one option, `{ isolation: 'repeatable read' }`. It changes only the BEGIN text, to `BEGIN ISOLATION LEVEL REPEATABLE READ`. `enter_session` stays the first statement (C-86).
  - Postgres refuses `SET TRANSACTION` after the first query, so the isolation cannot be set after `enter_session`.
  - A new test pins the option's BEGIN text. The nesting and exact-export tests do not change.
- **Order:**
  1. Set the R2 settings LOCAL.
  2. Call `begin_export`. Its refusals map to `404 not_found` or `403 step_up_required`, with byte-identical bodies for a viewer, a manager, a non-member and an unknown id (S1).
  3. Derive the table list, then read each table with `WHERE entity_id = $id` (S6) into a buffer capped at **64 MiB (unmeasured)**, checked as it grows (C3.2). Over the cap → `422 export_too_large`, before any byte is sent, with no event and no mail. On every exit path (commit, rollback, cancel, cap) the buffer is dropped and never touches disk (C3.4, S11).
  4. Answer `200` with S10's headers and `Content-Length`. The body is a stream of 64 KiB chunks from the buffer.
  5. When the consumer pulls past the last chunk: call `complete_export(id, sha256, bytes)`, COMMIT, then close the stream.
  - A cancel, a stream error, a failed commit or the 120 s cap rolls the transaction back and errors the stream. Then there is no event and no mail (S16, A5).
- **120 s cap (C3.1, unmeasured):** one wall-clock cap from `begin_export` to COMMIT, enforced by web.
  - Before each statement, web sets `SET LOCAL statement_timeout` to the time remaining, at least 1 s.
  - A timer covers the send phase.
  - At expiry, web errors the stream and rolls back.
  - Test: a slow read (pg_sleep on a fixture) and a slow consumer each hit the cap, and neither leaves an event.
- **Where the code lives:** the export module is `packages/ledger/src/export.ts`, where the journal-SQL lint keeps journal SQL. The route is a thin handler. Nothing touches disk (S11).
- **(Unmeasured):** that "the consumer pulled past the last chunk" means the adapter has handed the bytes to the socket. The S16 abort test uses a file of at least 4 MiB and aborts after the first chunk.

## R7 The re-check request
- **Route:** `POST /api/v1/entities/[id]/export/recheck`.
- **Browser:** reads the file's first line (`File.slice`, at most 4 KiB, up to the first LF) and posts that object alone. No other byte of the file leaves the machine.
  - A file with no LF in its first 4 KiB, or a first line that is not JSON, shows `#check-unreadable` with no request sent.
  - The file's own size is never limited, because only its first line is read.
  - The server still answers `413 too_large` and `400 invalid` as S19 and A9 require. The page maps both to `#check-unreadable`.
- **Server, in order:**
  1. Body cap of 4 KiB, from `Content-Length` and a counting reader both → `413 too_large`.
  2. The zod schema of R2's header, at depth ≤ 3. An unknown `format_version`, a `journal_number` that is not a positive integer string, an `entry_hash` that is not 64 lowercase hex, or an unknown `alg_version` → `400 invalid`.
  3. A `header.entity.id` that differs from the route's id → `not_this_entity`, before the definer runs (A9).
  4. `recheck_export`, under `statement_timeout = 60s`.
- **Answer:** `{result, journal_number, code}` only. Nothing from the file is echoed back, and the entity always comes from the route.
- **Which results carry a journal number** (design point 4):

| result | code | journal_number |
|---|---|---|
| `unchanged` | null | the file's n |
| `changed` | a verifier code (`entry_unchained`, `chain_orphan`, `number_gap`, `unknown_alg`, `downgrade`, `prev_mismatch`, `hash_mismatch`) | the first breaking entry, ≤ n |
| `changed` | `head_differs` | **null**. The chain through n recomputes cleanly, but its hash at n is not the file's. There is no first breaking entry: the page uses the file's own n in its text ("the ledger fingerprint at JE-n isn't the one in this file"). |
| `not_reached` | null | the ledger's current link count, which is below n |
| `no_head` | null | null |
| `not_this_entity` | null | null (answered before the definer runs) |

## R8 Page reads (design points 8, 9, 12)
- **Receipt:** `@poly/ledger` `lastExport(tx, entityId)` reads the latest visible `export.completed` row (S18). It returns `{at, actorUserId, fileName, sha256, bytes, head|null}`, with the file name rebuilt from the entity id and `at` (A6).
- **Card:**
  - four named rows, each tied to its table: Accounts (`ledger_account`), Journal entries (`journal_entry`), Raw imports (`raw_transaction`), Drafts (`draft`);
  - "N records in all", over the derived list;
  - Lots and Attachments rows appear only when their tables join the list.
  - These are current counts, read at page load under RLS.
- **Since the last export:**
  - current head from `ledger.head()`;
  - entries since = current `journal_number` minus the receipt's, since numbering is gapless;
  - a receipt with no head counts every current entry.
- **At the start of an export:** the time and the head come in the header line, the file's first bytes.
- **On screen:** `JE-` plus the zero-padded number and a shortened hash, with the full hash behind Copy (ARCH §3.2.9).

- **Who reaches the page** (design point 10):
  - The shell's `resolveEntity` (`apps/web/src/lib/shell/shell-data.ts` line 19) silently falls back to the hint or the first entity when `?entity=` is not one of the caller's. The export page must not use that fallback.
  - `settings/export/+page.server.ts` reads the raw `?entity=`. When it is absent, it uses the shell's resolved current entity.
  - It throws `error(404)` unless that id is in the caller's entity list with role `owner`. The list is `visible_entities`-backed, so a locked entity is absent.
  - So a viewer, a manager, a non-member, an unknown id and a locked owner all render the shell's own Page not found (`+error.svelte`), identically and without a redirect (S1, S2).
  - `tests/db/locked-routes.test.ts` already walks the new page and both routes.
- **The page drives the download** (design point 1). It downloads with `fetch` and a stream reader, counting lines against the header's `rows`, then saves the Blob.
  - The stream ends normally only after COMMIT (R6 step 5), so a clean end shows `#done`.
  - A stream error or a cancel shows `#dropped`.
  - On a reload the page reads the receipt.

## R8a The owners' email (A4, C1)
- **Worker.** `apps/worker/src/jobs/mail.ts` gains the kind `export_completed`, and `packages/mail` gains its template, drawn in `export-email.html`.
- **The exporter's name is read at send time.** A new definer, `app.export_mail_actor(p_outbox uuid) RETURNS TABLE (is_exporter boolean, name text)`:
  - owned by `poly_govern`, EXECUTE to `poly_worker`, a reserved literal of `packages/db/src/jobs.ts`;
  - for an outbox row of kind `export_completed`, it returns `is_exporter = (row.user_id = payload.exporter_user_id)` and the exporter's `user.name`, with control and bidi characters stripped (C1's ranges) and capped at 64 characters with `…`, or null.
  - So the worker never trusts a name or a "you" flag from web or from the payload.
- **Rendering.** The worker HTML-escapes the name. It writes `You` when `is_exporter`, and `An owner` when the name is null or empty. The name appears in the body only, never in the Subject or From (C1).
  - Test: C1's planted name, red first.
- **Content.** Time (UTC), entity name, `JE-n`, `alg_version`, the full 64-character hash, the file's SHA-256; or the `#empty` text. Nothing else of the books.

## R9 Tests (criterion 6, S22(3))
- **`tests/db/export-head.test.ts`:**
  - the file's journal rows, run through `tests/db/helpers/chain-encoder.ts`, recompute the header's head;
  - `verify_chain` answers `ok`, with a count equal to the head number.
- **S's red-first table** applies as written.
- **qa adds:**
  - R3's catalog test and canaries;
  - R4: an insert, an update and a delete on each of the 14 tables each bump the sequence;
  - TRUNCATE refused;
  - export, then guard 4, passes;
  - a post-export import makes guard 4 refuse (B4);
  - the grant refusals (B4);
  - R5: the begin/complete binding, and `55P03`;
  - R6: the two cap tests and the per-process limit.

## R10 Who builds what
| Sub-issue | Owns | Paths |
|---|---|---|
| backend-lead | Migration 0044 (R4, R5, with `export_mail_actor`). `definers.json` and `gate-check.sql`: six names. `permission-matrix.json`: two rows. `restore-lib.sh`: 14 names added to `LEDGER_TRIGGERS`. The `withSession` isolation option. `exportMailActor` in `jobs.ts`, with its `reservedLiterals` and `confined` entries. The ledger export module: `exportTables`, `lists.json`, `lastExport`, `recheckExport`. Both API routes, the registry, `openapi.json`, the rate actions. The `export_completed` worker kind and its mail template. | `packages/db/migrations/0044_*`, `packages/db/migrations/meta/**`, `packages/db/sql/definers.json`, `packages/db/src/{context,jobs,index}.ts`, `packages/ledger/**`, `packages/tenancy/permission-matrix.json`, `infra/postgres/gate-check.sql`, `infra/backup/restore-lib.sh`, `layers.json`, `apps/web/src/routes/api/v1/entities/[id]/export/**`, `apps/web/src/lib/api/**`, `apps/web/src/lib/server/rate-limit.ts`, `apps/worker/src/jobs/mail.ts`, `packages/mail/**` |
| frontend-lead | `/settings/export` (`+page.server.ts` with R8's owner check and `error(404)`; `+page.svelte` with every state in R11). The Export link in `SettingsNav.svelte`, owners only. The More-menu item on General Ledger, owners only. The `fetch` stream download and Blob save. The step-up hand-off (existing ConfirmDialog pattern). The local header read for the re-check. | `apps/web/src/routes/settings/export/**`, `apps/web/src/lib/shell/SettingsNav.svelte`, `apps/web/src/routes/general-ledger/**`, `apps/web/src/lib/export/**` (new) |
| qa-engineer | The seam and the red tests (R9, S's red-first table, the list below). `matrix.test.ts` (A8 as amended). `drill-trigger-list.test.ts` only if its fixture needs it. `DB_AREAS` entries for each new `tests/db` file. The suite-time delta, R4's concurrency measurement, and C3's time and peak memory at the largest fixture. | `tests/**`, `apps/web/src/**/*.test.ts`, `packages/*/src/**/*.test.ts` |
| devops-engineer | Not needed. The `restore-lib.sh` change is a list edit held by its test. The db job ran 660 s of its 900 s cap (run 48109229417); devops joins if it passes 720 s. | — |

**Paths:** the lead widens POLY-110 to `infra/backup/**`, `apps/worker/**` and `packages/mail/**` when filing the build sub-issues.

## R11 Drawn states → route and data source (design 2ff3427d)
This walk was made against design 2ff3427d. `js/export.js` lists 24 states, and each has a row below. `#locked` and `#locked-all` share one row. The owners' email (`export-email.html`) has a row of its own.

| State (`export.html#…`) | Route | Data source / trigger |
|---|---|---|
| `#reached-from` | `SettingsNav`; General Ledger More menu (`TopBar` `more` snippet) | Shown only if the caller's role on the current entity is `owner` (the shell's entity list) |
| `#export` | `GET /settings/export?entity=` | R8: four counts and the total; `lastExport`; `ledger.head()` for "entries since" |
| `#first` | same | `lastExport` returns null |
| `#step-up` | `POST …/export` → `403 step_up_required` | `begin_export` step 2; the existing step-up dialog, then the same POST once more |
| `#too-many` | `POST …/export` → `429 too_many` | `rate-limit.ts` `export`, the per-process limit of 2, or `55P03 export_in_progress` (A7, C3.3): one text |
| `#working-start` | the POST is in flight, no bytes yet | the server is building the buffer (R6 step 3) |
| `#working` | the response stream | header line: `exported_at`, `head`, `rows`; the bar counts row lines received against `rows` |
| `#done` | stream ends normally (after COMMIT) | header line's head; the SHA-256 the page computes over the bytes it received equals the event's (shown from `lastExport` on reload) |
| `#done-empty` | same | `head: null`, `head_reason: no_posted_entries`, `counts.raw_transaction = 0`, `counts.draft = 0` |
| `#done-unposted` | same | `head: null` with a non-zero raw_transaction or draft count |
| `#failed` | `POST …/export` → `500`, or a stream error before any byte | rolled back; operator reference is the log line's request id (S30) |
| `#too-big` | `POST …/export` → `422 export_too_large` | C3.2: the buffer passed 64 MiB while building; nothing sent |
| `#dropped` | stream errored or cancelled after the first byte | rollback (S16, A5); no event, no mail |
| `export-email.html` (an export, and no posted entries) | worker mail kind `export_completed` | outbox payload (R5.4) plus `export_mail_actor` (R8a) |
| `#check-working` | `POST …/export/recheck` in flight | — |
| `#check-ok` | `→ 200 {result:'unchanged', journal_number:n}` | `recheck_export`; "entries since" from `ledger.head()` |
| `#check-changed` | `→ 200 {result:'changed', journal_number, code}` | a verifier code with the first breaking number, or `head_differs` with null (R7 table) |
| `#check-not-reached` | `→ 200 {result:'not_reached', journal_number: current link count}` | `recheck_export` |
| `#check-no-head` | `→ 200 {result:'no_head'}` | the header's `head: null` |
| `#check-other` | `→ 200 {result:'not_this_entity'}` | the route id ≠ `header.entity.id`, decided before the definer |
| `#check-unreadable` | no request (no LF in 4 KiB, or not JSON), or `413 too_large`, or `400 invalid` | browser read and parse; server body cap and zod schema |
| `#not-found` | `GET /settings/export?entity=` → `error(404)` | R8 owner check; the API answers `404 not_found` via `begin_export`'s S1 order |
| `#no-mfa` | `POST …/export` → `403 step_up_required` for a user with no method | The page knows the user has no method from the shell's session data, and opens set-up (S2) |
| `#locked`, `#locked-all` | page load | the shell's locked state (POLY-166). A locked entity is absent from the list, so it gets `#not-found` |

Design point 1, which codes carry an entry number: see R7's table. A mismatch with no break up to the export's entry is `changed` / `head_differs` with `journal_number` null.

## Assertions that would pass a wrong build (for qa)
- "The file's head equals `head()`": passes when the two are read in different snapshots. Recompute the head from the file's rows (R9).
- "Re-check of an untouched ledger says unchanged": passes a stored-hash comparison. Add an edit made with triggers disabled, and a full recompute, and expect `changed` / `head_differs`.
- "`export.completed` exists after an export": passes when the event is written before the stream ends. Abort mid-stream on a file of at least 4 MiB and expect zero events and zero mail rows. Also assert the event's `sha256` equals the hash of the bytes the client received.
- "Guard 4 passes after an export": passes when the bump trigger is missing. Write to each of the 14 tables after the export and expect a refusal.
- "The derived list has 14 tables": passes a hand-typed list. Use the inversion canary (R3).
- "Every table appears in the file": passes for a table RLS hides. Seed at least one row per table and expect a count of at least 1 (S26).
- "A viewer gets 403": that is the step-up answer. A stepped-up viewer must get `404 not_found`.
- "The page 404s for a stranger": passes when the shell redirects to another entity with 200. Assert the status and the identical body for all five callers.
- "Mail names the exporter": passes with the name taken from the payload. Plant C1's name and assert the body is escaped and stripped and the Subject is unchanged.
- "TRUNCATE is refused": passes on a table that has the trigger but also a TRUNCATE grant. Use C4's catalog test.

## Unmeasured, with the test that measures each
- The 64 MiB cap and the limit of 2 exports per process: qa's persona export size, and C3's time and peak memory at the largest fixture (within 50% of a cap goes to the lead).
- R4's added write wait under a concurrent import: qa's concurrency measurement.
- That the last-chunk pull means the bytes reached the socket: the S16 abort test.
- The cost of the transition-table triggers on bulk import: the posting-bulk and import time deltas.

## Settled crossings
- **A8 and O5.** The lead's O5 gives the re-check a matrix row. An active `recheck-books` row with a probe on `recheck_export` raises line 35's count by **two**, not A8's one. Settled: seceng's amendment makes the row active with a probe (R5.6).


## Addendum 1: seceng's review (RV1–RV7)

Answers `process/cairn/reviews/POLY-110/security-ruling-review.md` (36767670). Where this addendum and the body differ, this addendum holds. The body is unchanged.

- **RV1. The re-check takes the lowest-numbered finding, which is what `verify-v1.sql` already returns.**
  - `verify-v1.sql`'s `first_break` is `SELECT f.at, f.code FROM findings f ORDER BY f.at, f.rank LIMIT 1` over every finding in the whole chain, and `judged` reports a finding before any `head_mismatch`. Rank only breaks ties at the same number.
  - So the single answer the embedded walk gives is the lowest-numbered break anywhere. A break at k ≤ n can never be masked by one above n, and `recheck_export` needs no bound of its own. The file stays embedded byte for byte.
  - `recheck_export` answers `changed` at k when that number is ≤ `p_number`. Only when it is above `p_number`, or there is no finding, does it compare the stored hash at n.
  - Red test (RV1): an edit to entry k ≤ n with triggers disabled (no recompute), plus a moved head above n, answers `changed` at k.
- **RV2. No `Content-Length`; the receipt confirms `#done`** (the lead's pick).
  - The file response is chunked, with no `Content-Length`. Its end is sent only after `complete_export` and COMMIT have returned (R6 step 5). A failed `complete_export` or COMMIT errors the stream, so the browser sees a failed download.
  - Progress counts row lines against the header's `rows`, as drawn.
  - After a clean end, the page calls `lastExport` and shows `#done` with the **receipt's** SHA-256 and head. A clean end with no receipt from this user whose `bytes` equals the byte count received renders `#dropped`.
  - The R2 line "with `Content-Length`" and R11's `#done` row are read this way.
  - Whether the edge proxy keeps a mid-body error as a failed download is **(unmeasured)**: the e2e check through the edge measures it.
- **RV3. `entity.name` stays in the header, capped.**
  1. The header's `entity.name` is the stored name, cut to its first **128 code points**, with `…` appended when cut. It is a label; the full name is not part of the record.
     - Worst case under `JSON.stringify`: 128 control characters of 6 bytes each, about 770 bytes.
     - A worst-case header today, with all 14 table names, 19-digit counts, the head, the marker and that name, is 2,169 bytes, measured with `JSON.stringify`. That is under the 4 KiB bound, with room for about 26 more tables at 72 bytes each.
     - A test builds the header from the live catalog with a 10,000-character name of `\u`-escaped characters, asserts it is at most 4,096 bytes, and checks that the re-check accepts it. If a later table pushes past the bound, CI fails.
  2. The re-check's zod schema takes `entity.name` as an optional string of at most 1,024 bytes and drops it. It is never passed to the definer, logged or echoed (RV3.2's canary test).
- **RV4. Adopted as written.**
  - `poly_govern` gets column grants of exactly `entity_journal_counter (entity_id, head_number)` and `journal_chain (entity_id, journal_number, entry_hash, alg_version)`, with the two role-targeted select policies. pgTAP pins both grants and both policies by name.
  - A catalog test holds that, of the `poly_govern`-owned functions, only `begin_export`'s body names those two tables.
- **RV5. Adopted as written.**
  - `export_mail_actor` returns zero rows for an unknown outbox id, and for a row of any other kind.
  - Its return type is pinned to `(is_exporter boolean, name text)`, and it never returns an email address.
  - It strips C1's ranges and caps at 64 characters inside the definer; the worker also escapes. Both layers are tested with C1's planted name.
  - EXECUTE goes to `poly_worker` alone, pinned by name in `definers.json` and `gate-check.sql`.
- **RV6. Adopted as written.** A test added to R8's page check: `?entity=` naming an entity where the caller is a viewer, while the caller owns another entity, answers `404`. It is never the other entity's page.
- **RV7. The page computes no hash.** R11's `#done` row reads "the receipt's SHA-256 and head, from `lastExport` after the stream ends" (RV2). Browser-side hashing stays out of scope (POLY-189).
- **R9 includes, by reference, the 13 red tests of `security-ruling-review.md` § "What qa must show red, beyond R9 and the wrong-build list"**, each shown red on its fault first.
- **Item 8. `journal_number` is a decimal string everywhere in JSON.** The re-check answer gives `journal_number` as a decimal string (e.g. `"214"`) or `null`, never a JSON number, matching the header and `head()`. The web route converts `recheck_export`'s `bigint` with `::text` or `String()`. The request header's `journal_number` stays a positive-integer string (`^[1-9][0-9]*$`), as R7 step 2 says. Values are bigint, so a JSON number would lose precision above 2^53.
- **Item 9. RV2 match on time as well as bytes** (seceng's condition on RV2).
  - The page shows `#done` only for a receipt whose `at` equals the header's `exported_at` **and** whose `bytes` equals the byte count received. Anything else renders `#dropped`.
  - **Equal by construction.** `begin_export` also returns `exported_at`, taken from `now()`. The `export.completed` row's `created_at` defaults to `now()` in the same transaction. `now()` is fixed for a transaction, so the two are the same instant.
  - Both are written in one text form, `to_char(<ts> AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`. `begin_export` returns it, and the header carries it verbatim; web never formats a JavaScript `Date` for it.
  - `lastExport` returns the event's `created_at` in the same form as its `at` field. The page compares `at` with the header's `exported_at` as strings.
  - Red test: export twice with no change to the books, and make the second `complete_export` fail after the last chunk. The page shows `#dropped`, not the first export's receipt.
- **Item 10. R4's bump triggers: three per table, not one** (backend-lead's report; replaces R4's single `AFTER INSERT OR UPDATE OR DELETE … REFERENCING OLD TABLE AS o NEW TABLE AS n` trigger).
  - **Why R4 cannot be built as written.** PostgreSQL 17 refuses it. CREATE TRIGGER: "Multiple events can be specified using OR, except when transition relations are requested." OLD TABLE is allowed only on a trigger that can fire on UPDATE or DELETE; NEW TABLE only on UPDATE or INSERT.
  - **Form, option (a).** Each exported table gets three statement-level triggers, each `AFTER … FOR EACH STATEMENT`, `ENABLE ALWAYS`, all executing the one definer `app.bump_write_seq()`:
    - `<table>_95_write_seq_ins`: `AFTER INSERT … REFERENCING NEW TABLE AS n`;
    - `<table>_95_write_seq_upd`: `AFTER UPDATE … REFERENCING OLD TABLE AS o NEW TABLE AS n`;
    - `<table>_95_write_seq_del`: `AFTER DELETE … REFERENCING OLD TABLE AS o`.
  - **The definer.** It branches on `TG_OP` and reads only the transition tables that event supplies (`n`; `o ∪ n`; `o`). It then locks the distinct `entity_id`s in ascending order and adds one, as R4 says. One definer stays one `definers.json` entry.
  - **Not option (b).** Row-level triggers would run once per row of a bulk import; statement-level keeps A3's form.
  - **Catalog test (B4, restated).** Across schemas `public` and `app`, the set of `(table, trigger name)` pairs whose name matches `_95_write_seq_(ins|upd|del)$` equals the cross product of the derived export list with `{ins, upd, del}`, both directions. So every exported table carries all three, with the right event and transition tables, `tgenabled = 'A'` and `tgfoid` = `app.bump_write_seq()`, and no other table carries any. That is 14 × 3 = **42 triggers** today.
  - **Drill list.** `LEDGER_TRIGGERS` in `infra/backup/restore-lib.sh` holds 56 names at 9269a2d3 and gains the 42, for **98**. `tests/db/drill-trigger-list.test.ts` holds it equal to the catalog.
  - **Tests.** R9's bump tests stay: an insert, an update and a delete on each of the 14 tables each move `seq`, which shows each of the 42 fires.


## Addendum 2: exact refusals and the re-check's transaction (qa's red tests)

- **A2.1 Every refusal R4 and R5 name, exactly.** Each is a `RAISE EXCEPTION '<message>' USING ERRCODE = '<code>'`, with the message the bare text shown. A malformed argument uses `22023`, as `0009`, `0011` and `0015` already do. The new texts are marked *new*.

| Function | Case | Message | SQLSTATE |
|---|---|---|---|
| `begin_export` | the entity is locked, or the caller is not its owner (S1 steps 1 and 3) | `not_found` | `P0001` |
| `begin_export` | no step-up within 5 minutes | `step_up_required` | `42501` |
| `begin_export` | the transaction is not REPEATABLE READ or SERIALIZABLE | `export_needs_snapshot` | `42501` |
| `begin_export` | the per-entity advisory lock is taken | `export_in_progress` | `55P03` |
| `begin_export` | a second begin in the same transaction | `export_begun` | `42501` |
| `complete_export` | no `export_begun` row for this xid, user and entity | `export_not_begun` | `42501` |
| `complete_export` | `p_sha256` is null or does not match `^[0-9a-f]{64}$` | `export_bad_sha256` *(new)* | `22023` |
| `complete_export` | `p_bytes` is null or ≤ 0 | `export_bad_bytes` *(new)* | `22023` |
| `recheck_export` | the entity is locked, or the caller is not its owner | `not_found` | `P0001` |
| `recheck_export` | `p_number` ≤ 0; or `p_number` is not null and `p_hash` is null or does not match `^[0-9a-f]{64}$` | `recheck_bad_head` *(new)* | `22023` |
| the 14 tables' existing TRUNCATE triggers | TRUNCATE (C4) | `TRUNCATE on <table> is not permitted` (`app.refuse_truncate()`, 0003) | `42501` |

- **Check order.** `complete_export` checks `export_not_begun` first, then the two `22023` cases. `recheck_export` checks lock and owner first, then `recheck_bad_head`, so a stranger never learns which argument was wrong.
- **Refused by PostgreSQL itself, not by our code:** `poly_app`, `poly_worker` and `poly_govern` writing `app.entity_write_seq` (B4), and a direct call of a definer a role cannot execute. These answer `42501` with PostgreSQL's own `permission denied for …` text, so qa asserts the SQLSTATE and the `permission denied for` prefix only.
- **Not a refusal:** `export_mail_actor` answers zero rows for an unknown id or another kind (RV5).

- **A2.2 The re-check's transaction.**
  - The route runs `recheck_export` in `withSession`'s default, READ COMMITTED, under `SET LOCAL statement_timeout = '60s'`.
  - `recheck_export` refuses no isolation level. It reads the verifier's answer and the stored hash at `p_number` in **one** SELECT: the embedded `verify-v1.sql`, byte for byte, as a subquery joined to the `journal_chain` row at `p_number`. That one statement has one snapshot at any level, so a posting committed mid-call cannot split the two reads.
  - qa's assumption holds.


## Addendum 3: the sequence table's own two triggers (backend's call)

- **A3.1 Both triggers are `ENABLE ALWAYS` and both go on the drill list, which holds 100 names.** They follow the counter they mirror, and the ledger's naming:
  - **`public.entity:entity_89_write_seq`**: the `AFTER INSERT … FOR EACH ROW` trigger on `entity` that runs `app.create_write_seq()`. It mirrors `entity_90_journal_counter`, which is `ENABLE ALWAYS` and listed.
  - **`app.entity_write_seq:entity_write_seq_91_no_truncate`**: the `BEFORE TRUNCATE` trigger that runs `app.refuse_truncate()`. It mirrors `entity_journal_counter_91_no_truncate` and `job_grant_91_no_truncate` (in schema `app`), which are both `ENABLE ALWAYS` and listed.
  - **Count:** `LEDGER_TRIGGERS` is 56 + 42 + 2 = **100**. This replaces item 10's 98. `tests/db/drill-trigger-list.test.ts` holds it equal to `pg_trigger`.
- **A3.2 Two names change from the build at backend-110's 0044.**
  - `entity_write_seq_no_truncate` becomes **`entity_write_seq_91_no_truncate`**. Every ledger-side guard table uses `_91_no_truncate`; the bare `_no_truncate` form belongs to the identity tables, which are not listed.
  - `entity_91_write_seq` becomes **`entity_89_write_seq`**, so it fires first. PostgreSQL 17, CREATE TRIGGER: "If multiple triggers of the same kind are defined for the same event, they will be fired in alphabetical order by name."
    - As named in the build, `entity_90_journal_counter` and `entity_91_seed_chart` fire before it. They insert into `entity_journal_counter` and `ledger_account`, and those inserts' `_95_write_seq_ins` triggers fire before the seq row exists, so `bump_write_seq`'s UPDATE silently matches no row.
    - At `_89`, the seq row exists before any exported row of the entity is written, so every write bumps it. A test asserts this: a new entity's `seq` equals the number of statements that wrote exported rows in its creation, which is more than zero.
- **A3.3 `app.export_begun`'s trigger is not listed.** `export_begun_no_truncate` stays in mode O, off the list. It holds only per-transaction rows, as the identity tables' `_no_truncate` triggers do.
- **A3.4 C4's catalog test names the sequence table's trigger.** For each of the 14 derived tables and `app.entity_write_seq`, it asserts:
  - a `BEFORE TRUNCATE` trigger named `<table>_91_no_truncate`, executing `app.refuse_truncate()`, with `tgenabled = 'A'`;
  - no TRUNCATE grant held by any role other than `poly_owner` or the superuser.

  Red first: drop `entity_write_seq_91_no_truncate`, or set it to mode O, and the test fails.


## Addendum 4: what the write sequence promises, and `recheck_export`'s settings (the build's first run)

- **A4.1 The contract is "at least once".** Every statement that writes a row of an exported table raises the `seq` of each entity it wrote, by **at least one**. A statement that writes no exported row leaves `seq` alone.
  - Guard 4 and the export's marker test equality only. Any write makes the marker differ; how far it moves carries no meaning, and nothing reads the step size.
  - "Exactly one per statement" is not a property of the ledger as built. Existing triggers on exported tables write other exported tables, and each of those writes is its own statement with its own bump.
  - **The cascades**, read from 0034–0042: a scan of the trigger functions' INSERT, UPDATE and DELETE targets, plus `app.chain_entry` read by hand.
    - `journal_entry` INSERT: `journal_entry_10_stamp` updates `entity_journal_counter`. At commit, the deferred `journal_entry_50_chain` inserts into `journal_chain` and updates `entity_journal_counter`.
    - `draft_line` INSERT, UPDATE and DELETE: `draft_line_50_bump_*` updates `draft`.
    - `draft` UPDATE OF `entry_id`: `draft_60_flip` updates `raw_transaction`, and `draft_70_drop_lines` deletes from `draft_line`.
    - The scan's completeness is **(unmeasured)**. The contract and the tests below do not depend on it.
  - **What the tests assert.** They replace the "exactly 1 per statement" assertions.
    1. For each of the 42 `_95_write_seq_*` triggers, one statement of its event on its table moves the entity's `seq` by **at least 1**. That shows each trigger fires.
    2. One `INSERT` of three `import_batch` rows for one entity moves `seq` by **exactly 1**. That pins the statement-level form: a row-level build moves it by 3. `import_batch` is used because no trigger on it writes any other table.
    3. An `UPDATE` matching zero rows of an exported table leaves `seq` **unchanged**. A statement trigger fires on zero rows, and the bump must find no entity.
    4. A write to entity A leaves entity B's `seq` **unchanged**.
- **A4.2 `recheck_export` carries exactly `verify_chain`'s five settings** (0042), in this order. qa pins `proconfig` equal to `app.verify_chain`'s own, read from `pg_proc` in the same test, so the two cannot drift apart. They are these, in this order:
  - `search_path=""`
  - `TimeZone=UTC`
  - `DateStyle=ISO, YMD`
  - `IntervalStyle=postgres`
  - `bytea_output=hex`

  The embedded `verify-v1.sql` must give the same answer in the re-check as in `verify_chain` and the drill. These settings fix the text forms it hashes and compares, so the re-check cannot drift from the verifier with a caller's session settings. `begin_export` and `complete_export` keep `search_path` alone; they run no `verify-v1.sql`.
