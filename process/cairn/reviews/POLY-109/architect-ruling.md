---
kind: review
issue: POLY-109
sub-issue: POLY-109b
author: architect
base: cf0226f6
status: ruling (conditions at 43a02e6b, lead decisions at 9e575841, Principal's at cf0226f6)
---
# POLY-109 ruling: ledger hash chain, verifier, drill

Sources: POLY-109 criteria and the team-lead comments (drill list; O6/O7 @ c547f8a3; H28, operator address, DR12 @ 9e575841); seceng conditions H1–H33 and §9 (`seceng-conditions.md` @ 43a02e6b); the Principal's decisions (issue comment and DECISIONS 2026-12-07 @ cf0226f6); my inventory (`architect-inventory.md` @ 9043799d). Every H is adopted; §11 answers each by id. Nothing in this ruling waits on a decision. Numbers are counted against the tree at 9e575841: migrations end at `0040_posting_rules.sql`; the catalog holds 51 ENABLE ALWAYS triggers (50 on `public`, 1 on `app`); `LEDGER_TRIGGERS` lists 20.

## 1. Shape

- **Write.** `app.chain_entry()` (poly_journal, deferred constraint trigger on `journal_entry`) hashes each entry at commit, inserts its `journal_chain` row and moves the head on `entity_journal_counter`, under the counter row lock the stamp already holds.
- **Judge.** `app.verify_chain(uuid)` (new role `poly_verify`) recomputes one entity's chain from the seed with its own SQL text (§5), and records its own verdict: `ledger.chain_verified`, or `ledger.chain_break` + notification + owners' mail. The worker lists live entities through `app.verify_targets()`, calls `verify_chain` per entity, and mails the operator. The worker holds no ledger read and no job marker; K1 and K2 are unchanged (H28).
- **Read.** `head(tx, entityId)` in `@poly/ledger` reads the counter head under the caller's tenant RLS.
- **Drill.** DR12 runs the same verifier SQL file from the repository on each restored instance; `LEDGER_TRIGGERS` becomes every ENABLE ALWAYS trigger on `public` plus `app.job_grant_91_no_truncate`, 56 in all, proved by a catalog test.

## 2. Migrations 0041 and 0042

**`0041_ledger_chain_tables.sql`** (generated from `packages/db/src/schema/ledger.ts`, with `meta/0041_snapshot.json` and its `_journal.json` entry):

- `journal_chain`: `entity_id uuid NOT NULL`, `journal_number bigint NOT NULL CHECK (journal_number >= 1)`, `entry_id uuid NOT NULL`, `prev_hash bytea NOT NULL CHECK (octet_length(prev_hash) = 32)`, `entry_hash bytea NOT NULL CHECK (octet_length(entry_hash) = 32)`, `alg_version smallint NOT NULL CHECK (alg_version >= 1)` — **no default on any column** (H8, H21). `PRIMARY KEY (entity_id, journal_number)`, `journal_chain_entry_id_key UNIQUE (entry_id)`. FKs, NO ACTION: `(entity_id, entry_id)` → `journal_entry (entity_id, id)`; `entity_id` → `entity (id)`. RLS enabled.
- `entity_journal_counter` gains `head_number bigint NOT NULL DEFAULT 0` (CHECK `head_number >= 0`) and `head_hash bytea` (CHECK `octet_length(head_hash) = 32`). The schema declares `head_hash` NOT NULL; the builder hand-edits the generated `ADD COLUMN` to omit `NOT NULL` (one line, comment says why) because populated counters have no seed yet; 0042 fills it and sets NOT NULL. The snapshot keeps NOT NULL, so the next `generate` diffs empty.

**`0042_ledger_chain_rules.sql`** (custom; runs as poly_migrator with `SET ROLE poly_owner`; ends on poly_owner with CREATE on `app` revoked from every role it granted). Order:

1. `journal_chain` FORCE RLS; `REVOKE ALL … FROM PUBLIC`. Policies (H1), no others: `journal_chain_select` FOR SELECT TO poly_app USING `entity_id = any(((SELECT app.visible_entities()))::uuid[])`; `journal_chain_journal_insert` FOR INSERT TO poly_journal WITH CHECK (true); `journal_chain_journal_select` FOR SELECT TO poly_journal USING (true); `journal_chain_verify_select` FOR SELECT TO poly_verify USING (true); `journal_chain_purge_select` / `journal_chain_purge_delete` TO poly_purge USING (true). Grants: SELECT to poly_app; SELECT, INSERT to poly_journal; SELECT to poly_verify; SELECT, DELETE to poly_purge.
2. Counter: `GRANT UPDATE (head_number, head_hash)` to poly_journal (with the existing `last_number`, H5). `counter_journal_insert` is replaced: WITH CHECK `last_number = 0 AND head_number = 0 AND head_hash = <seed(entity_id)>` (H6), the seed expression inline (§3.1).
3. `app.refuse_journal_row()` (poly_owner's) is replaced; its counter branch becomes the H5 guard (§4.1). `journal_chain_05_refuse`, `journal_chain_90_append_only`, `journal_chain_91_no_truncate`, using the existing three functions, ENABLE ALWAYS (H3).
4. poly_verify's grants and policies (§5.3); `app.verify_targets()`, `app.verify_chain(uuid)` created as poly_verify.
5. poly_journal's functions (as poly_journal): `app.create_journal_counter()` replaced to insert the seed; `app.journal_entry_stamp()` replaced to NFC-normalise `description` and `source_ref` (§3.2), nothing else changed; new `app.chain_entry()` and `app.journal_line_chain_guard()`.
6. Backfill (§4.4, H31, lead O7), then seeds' NOT NULL: `ALTER COLUMN head_hash SET NOT NULL`.
7. Triggers: `journal_entry_50_chain` (constraint, AFTER INSERT, DEFERRABLE INITIALLY DEFERRED, FOR EACH ROW, `app.chain_entry()`), `journal_line_15_chain_guard` (BEFORE INSERT, FOR EACH ROW), both ENABLE ALWAYS.
8. The mail outbox CHECK gains `ledger_chain_break`.
9. EXECUTE hand-backs as 0034 does.

## 3. The canonical encoding, alg_version 1

The spec lives at **`packages/ledger/chain/ENCODING.md`**, the vectors at **`packages/ledger/chain/vectors.json`**, the verifier SQL at **`packages/ledger/chain/verify-v1.sql`**. The text below is normative; the builder copies it into ENCODING.md.

### 3.1 Bytes

- **Field.** `int4send(octet_length(b)) ‖ b`, where `b = convert_to(text_form, 'UTF8')`: a 4-byte big-endian signed length, then the bytes. **NULL** is the 4 bytes `ff ff ff ff` (length −1) and nothing else, so NULL ≠ `''` (length 0). Every field is a field; nothing is delimiter-separated (H15).
- **Canonical(entry) =** E1 … E13, then for each line in `line_no` ascending, L1 … L10.
  - E1 `alg_version` (`'1'`), E2 `entity_id`, E3 `journal_number`, E4 `id`, E5 `posting_date`, E6 `description`, E7 `actor_kind`, E8 `actor_id`, E9 `reverses_entry_id`, E10 `replaces_entry_id`, E11 `source_ref`, E12 `created_at`, E13 line count.
  - L1 `line_no`, L2 `id`, L3 `entry_id`, L4 `entity_id`, L5 `account_id`, L6 `currency`, L7 `native_amount`, L8 `base_amount`, L9 `fx_rate`, L10 `memo`.
  - **Excluded:** `journal_entry.created_txid` — an internal transaction id, not a fact of the entry; the open-entry check uses it, nothing reads it after commit. Every other column of the two tables is encoded (12 + 10 columns; H16).
- **Text forms (H17)**, none read a session setting:
  - uuid: `x::text` (lowercase, hyphenated);
  - bigint, integer, line count: `x::text`;
  - numeric: `x::text` of the stored value, which carries the column's scale (`numeric(20,4)`: four decimals; `fx_rate numeric(20,10)`: ten), `-` only, no exponent;
  - date: `extract(year FROM d)::int::text || to_char(d, '-MM-DD')`, so 2026-12-06 is `2026-12-06` and a year BC is negative (no `YYYY` collision); a non-finite value is `d::text` (`infinity`, `-infinity`);
  - `created_at`: with `u = created_at AT TIME ZONE 'UTC'`, `extract(year FROM u)::int::text || to_char(u, '-MM-DD"T"HH24:MI:SS.US"Z"')`; non-finite as `created_at::text`;
  - text (`description`, `actor_kind`, `source_ref`, `currency`, `memo`): the stored value, unchanged.
- **Seed (H13):** `sha256(convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') ‖ uuid_send(entity_id))`. Recomputed by every verifier, never read from the counter.
- **Link:** `entry_hash = sha256(prev_hash ‖ canonical(entry))`, `prev_hash` as 32 raw bytes: the previous link's `entry_hash`, or the seed for journal number 1 (H19). `sha256` is `pg_catalog.sha256(bytea)`; no extension.

### 3.2 Unicode (H18)

Text is normalised **once, at write**, by Postgres alone: the stamp sets `NEW.description := normalize(NEW.description, NFC)` and the same for `source_ref`; `journal_line_chain_guard()` does it for `memo`. The hash covers the stored bytes and never normalises, so the trigger and every verifier hash identical bytes and no two Unicode tables have to agree. The length and D31 text CHECKs run after BEFORE triggers, so they judge the normalised text. Rows posted before 0042 keep their bytes; they are hashed as stored. pgTAP asserts `server_encoding = 'UTF8'`.

### 3.3 Vectors (H14, H15, H18)

`vectors.json`: each vector gives the row values (entity, entry, lines), `prev_hash` hex, the expected canonical bytes hex and `entry_hash` hex; a `seeds` array gives entity id → seed hex. The expected values are computed by a **TypeScript reference encoder that exists only in the test** (`packages/ledger/src/chain-vectors.test.ts`), written from ENCODING.md, never from the SQL. One vector's bytes are also written out by hand in ENCODING.md. Classes, at least: a plain two-line entry; a reversal (E9 set); a 500-line entry is not required, a 50-line one is; combining marks; a non-NFC input (stored by a superuser insert, so the hash of the raw bytes is pinned); an emoji; a right-to-left mark in a memo stored by superuser; a 500-character memo; NULL vs `''` memo; a memo text moved to the adjacent description; text containing `ff ff ff ff`-looking content; `fx_rate` NULL vs set; negative and zero `base_amount`. Each collision pair asserts distinct hashes.

## 4. The chain in the database

### 4.1 Counter guard (H5), in `app.refuse_journal_row()`, poly_journal UPDATE on `entity_journal_counter`

Checked in this order, each `ERRCODE = '42501'`:

1. `OLD.head_hash IS NULL` (0042 only): allowed only when `entity_id`, `last_number`, `head_number` are unchanged and `NEW.head_hash` = seed; else `journal chain seed is fixed`.
2. `entity_id` changed, or `last_number` ∉ {old, old + 1}: `journal counter moves by one` (existing text).
3. `head_number` ∉ {old, old + 1}: `journal chain head moves by one`.
4. `(head_hash IS DISTINCT FROM old) <> (head_number <> old)`: `journal chain head hash moves with its number`.
5. `NEW.head_number > NEW.last_number`: `journal chain head is past the last number`.
6. Not exactly one of `last_number`, `head_number` moved: `journal counter moves by one`.

Positives (H5): the stamp's `last_number` step alone; the chain's head step alone.

### 4.2 `app.chain_entry()` (H8, H9, H11, H17, H19)

SECURITY DEFINER, owner poly_journal, `SET search_path = ''`, `SET TimeZone = 'UTC'`, `SET DateStyle = 'ISO, YMD'`, `SET IntervalStyle = 'postgres'`, `SET bytea_output = 'hex'`; no dynamic SQL. It uses `NEW.id` and `NEW.entity_id` only, and reads the entry and its lines itself (H8; it also makes §4.4 possible):

1. `SELECT … FROM public.entity_journal_counter WHERE entity_id = NEW.entity_id FOR UPDATE`; none: `no journal counter for entity <id>` (P0002, existing text).
2. A `journal_chain` row for `NEW.id` exists: `journal entry <id> is already chained` (23505).
3. The entry's `journal_number <> head_number + 1`: `journal entry <id> is out of chain order` (23514).
4. Encode per §3.1, hash, `INSERT INTO public.journal_chain` with `alg_version` the constant `1`, `UPDATE … SET head_number = head_number + 1, head_hash = <hash>`. Returns NULL.

**Order (H11).** `journal_entry_50_chain` sorts after `_20_lines`, `_30_mirror` and `_40_import`, so for one entry event it fires last of the four; the line-event balance triggers queued later fire after it. Correctness does not depend on this: any deferred failure aborts the transaction, chain row and head move included. A correction's two entries are queued in insert order, which is number order, and step 3 refuses any other order.

### 4.3 Late-line guard (H12)

`app.journal_line_chain_guard()`, poly_journal definer, trigger `journal_line_15_chain_guard`, sorting after `journal_line_10_open_entry`, so a non-manager gets `journal_line`'s RLS text from `_10` first. If a `journal_chain` row exists for `NEW.entry_id`: `journal entry <id> is chained` (42501). Otherwise it NFC-normalises `memo` and returns NEW.

### 4.4 Backfill (H31, lead O7), in 0042, one transaction

1. `LOCK TABLE public.journal_entry, public.journal_line IN SHARE ROW EXCLUSIVE MODE` before anything is read, so no posting commits between the backfill's snapshot and step 7's trigger.
2. Consistency check, as the owner: every entry has ≥ 2 lines and sums to zero; numbers per entity are `1..N` without a gap; every live entity has a counter and `last_number = N`. Any failure: `chain backfill: the ledger is not consistent (<check>)` with `<check>` one of `lines`, `numbering`, `counter` (23514). The migration aborts.
3. As poly_journal, seed every counter (`head_hash` NULL → seed; §4.1 rule 1).
4. Temporary table `app.chain_backfill (id uuid, entity_id uuid)` with a non-deferred AFTER INSERT row trigger running `app.chain_entry()`. A loop inserts one row per entry, ordered by `entity_id, journal_number`; each insert chains one entry with the same function new postings use. The H9 order check makes a misordered backfill fail the migration.
5. Drop the trigger and the table; `head_hash` SET NOT NULL.

Correct on an empty ledger (steps 2–4 do nothing) and a populated one. What the backfill vouches for: nothing earlier than itself (seceng writes that into SECURITY, S-O2).

### 4.5 Purge order (H4)

`app.purge_entity` is not built (§3.4). When it is: after the tombstone and the `entity.purged` event (which records the final head `{head_number, head_hash}`), delete `journal_chain` before `journal_entry`, since its FK points there. ARCH §3.4's order is updated now.

## 5. The verifier

### 5.1 `verify-v1.sql` (H22, H23, H24)

One SELECT, no parameter, no trailing semicolon, reading only `public.entity`, `public.entity_journal_counter`, `public.journal_entry`, `public.journal_line`, `public.journal_chain` and `pg_catalog` built-ins. It never calls an `app.` function. Output: one row per live entity (`purged_at IS NULL`): `entity_id uuid, verdict text, journal_number bigint, entries bigint`. Set-based, no recursion: each link is recomputed from its **stored** `prev_hash`, and separately each `prev_hash` is compared to the previous stored `entry_hash` (the seed for link 1). Together that is a full recompute from the seed (H23), never a checkpoint.

Break codes, fixed (H22), and the verdict is the first that applies: `no_counter`; then the lowest journal number among the link codes, ties in this order: `entry_unchained` (entry, no chain row), `chain_orphan` (chain row with no entry, an entry of another entity, or a different journal number), `number_gap` (numbers not `1..N`), `unknown_alg` (`alg_version <> 1`), `downgrade` (lower than an earlier link's), `prev_mismatch`, `hash_mismatch`; then `head_mismatch` (`head_number <> N` or `<> last_number`, or `head_hash` ≠ link N's hash, or ≠ the seed when N = 0), reported at `head_number`; else `ok`. `journal_number` is null for `ok` and `no_counter`.

### 5.2 `app.verify_chain(uuid)` and `app.verify_targets()` (H25–H28)

Both SECURITY DEFINER, owner **poly_verify** (new: NOLOGIN, NOBYPASSRLS, granted to poly_migrator `INHERIT FALSE, SET TRUE`), the same `SET` clauses as §4.2, EXECUTE revoked from PUBLIC, granted to poly_worker only.

- `verify_targets() RETURNS SETOF uuid`: ids of live entities. Nothing else.
- `verify_chain(p_entity uuid) RETURNS TABLE (verdict text, journal_number bigint, entries bigint)`. Its body embeds `verify-v1.sql` byte for byte between the markers `-- BEGIN packages/ledger/chain/verify-v1.sql` and `-- END packages/ledger/chain/verify-v1.sql`, as `SELECT … FROM (<file>) v WHERE v.entity_id = p_entity`. That is one statement, so one snapshot (H23); the worker also opens each call's transaction REPEATABLE READ.
  - Unknown or tombstoned entity: returns `('unknown_entity', NULL, 0)` and writes nothing.
  - `ok`: one `audit_event` (`actor 'system'`, `kind 'ledger.chain_verified'`, `entity_id`, payload `{"entries": n, "head_number": n}`).
  - A break code: one `audit_event` `ledger.chain_break` (payload `{"code", "journal_number", "entries"}`), always. Then, unless a `ledger.chain_break` event for the entity exists in the past 24 h, one `notification` per owner (`kind 'ledger.chain_break'`, the same payload) and one `app.mail_outbox` row per owner (`kind 'ledger_chain_break'`, `to_address` the owner's `user.email`, payload `{"entity_name", "code", "journal_number"}`). The 24 h gate stops a restart loop from mailing owners on every start.
  - No other write (H28).

### 5.3 poly_verify's reach (H28), every grant column-exact with a `TO poly_verify` policy

- SELECT on `journal_entry`, `journal_line`, `journal_chain`, `entity_journal_counter` (USING true).
- SELECT `(id, name, purged_at)` on `entity` (USING true).
- SELECT `(entity_id, user_id, role)` on `membership` USING `role = 'owner'`.
- SELECT `(id, email)` on `user` USING an owner membership exists.
- SELECT `(entity_id, kind, created_at)` on `audit_event` USING `kind IN ('ledger.chain_break', 'ledger.chain_verified')`.
- INSERT `(entity_id, actor, kind, payload)` on `audit_event` WITH CHECK the same two kinds.
- INSERT `(entity_id, recipient_user_id, kind, payload)` on `notification` WITH CHECK `kind = 'ledger.chain_break'`.
- INSERT `(user_id, kind, to_address, payload)` on `app.mail_outbox` WITH CHECK `kind = 'ledger_chain_break'`.
- USAGE on schemas `public` and `app`; plpgsql.

Role registration (every list that names the seven definer owners): `packages/db/sql/roles.sql` (creation, plpgsql, membership, default privileges, schema usage), `packages/db/src/migrate.ts` (both lists), `packages/db/src/migrations-check.ts` `DEFINER_OWNERS` (7 → 8), `infra/postgres/gate-check.sql` `member_want`, pgTAP `01_roles.sql` and `03_role_hygiene.sql` ("seven" → "eight").

### 5.4 The worker job

`apps/worker/src/jobs/ledger-verify.ts`, in `buildJobs` as `ledger.verify`, `everyMs` 7 × 24 × 60 MINUTE (604 800 000, under setInterval's 2³¹−1 cap). It runs at worker start too, as every job does. Per run:

1. `verifyTargets()`; a failure fails the run whole.
2. Per entity, `verifyChain(id)` in its own REPEATABLE READ transaction with a 60 s statement timeout (unmeasured). A throw counts the entity `unreadable` (H25); the run goes on.
3. Log `ledger_verify.run` with `{live, ok, broken, unreadable}` only (H27, C-33).
4. If `broken + unreadable > 0`, or step 1 failed: one operator mail through the mailer, to `OPERATOR_ALERT_EMAIL`, subject `Polycarpic SEV1: ledger chain check failed`, body the counts and per entity `entity id, verdict, journal number` (no names), idempotency key `ledger-verify-<run start ISO>`. No mailer (development): log only.

Wrappers `verifyTargets()` and `verifyChain(id)` go in `packages/db/src/jobs.ts`; their SQL names no journal table, so `poly/journal-sql-in-ledger` is not touched.

### 5.5 Operator address (lead decision)

**`OPERATOR_ALERT_EMAIL`**: `packages/config/src/registry.ts` row `{ var: 'OPERATOR_ALERT_EMAIL', services: ['worker'], required: false, shape: 'line', secret: false }`; `check.ts` refuses a staging or production worker without it (`OPERATOR_ALERT_EMAIL`, `not_set`, `OPERATOR_ALERT_EMAIL is not set`) and refuses a value that is not one address (`invalid`). The address lives only in a root-owned env file, read by the worker at start; it is never stored in the database, so no row a login role can write redirects the operator's copy (seceng §9). Delivered as MAIL_FROM is: `provision.sh --stage host` gains `--alert-email <addr>` and writes `/etc/polycarpic/<project>-alert.env`, listed in the worker's `env_file` only (`infra/compose/staging.yml`, `prod.yml`). devops confirms which compose-policy files must admit the new file.

**Operator steps before the merge** (the lead tells the Principal): re-run provision on staging `--stage host … --alert-email <addr>` and `--stage database --project staging` (which applies `roles.sql`, creating `poly_verify`; without it `migrate` refuses `roles-missing` and the deploy fails). The same two on prod before the first prod release that carries 0042.

### 5.6 What is not built here

The notification row is written but not shown: `app.my_notices()` returns invitation kinds only, and showing a SEV1 in the avatar popover is a UI change that goes design-first. Open point for the lead (§10).

## 6. `head(tx, entityId)` (H30)

`packages/ledger/src/chain.ts`, exported from `@poly/ledger`: `head(tx, entityId): Promise<{ journalNumber: string; entryHash: string; algVersion: number } | null>`. One query under the caller's RLS: the counter row joined to the `journal_chain` row at `(entity_id, head_number)`. It returns null when there is no row (non-member or unknown id: the same null) or `head_number = 0`. `entryHash` is 64 lowercase hex. It is the head ARCH calls `ledger.head(entity)`.

## 7. The drill (H32, H33, lead O6 and S-O5)

- **`LEDGER_TRIGGERS`** becomes schema-qualified, `<schema>.<table>:<trigger>`, read with `to_regclass('<schema>.<table>')` (a missing table reads `absent`, no longer an unreadable L4). Contents: the 50 `public` ENABLE ALWAYS triggers now in the catalog, `app.job_grant:job_grant_91_no_truncate`, and the 5 this loop adds (`journal_chain_05_refuse`, `journal_chain_90_append_only`, `journal_chain_91_no_truncate`, `journal_entry_50_chain`, `journal_line_15_chain_guard`): **56**. The PASS text reads `56 ledger triggers armed` (the tests pin 20 at `drill.test.ts:84`, `ledger-check.test.ts:70,76`).
- **Catalog test** (`tests/db/drill-trigger-list.test.ts`, new, needs a `DB_AREAS` entry): on a freshly migrated database, the set of `(schema.table, tgname)` with `tgenabled = 'A'` and not internal, in schemas `public` and `app`, equals the list parsed from `restore-lib.sh`. Set equality, not a count. The exclusion list is empty.
- **DR12**: one line per restored instance (`need` 2, as DR9). It runs `SET TimeZone = 'UTC'; SET DateStyle = 'ISO, YMD';` and then `packages/ledger/chain/verify-v1.sql` read from the checkout (`$HERE/../packages/ledger/chain/verify-v1.sql`), as `postgres`. It never calls the restored database's `app.verify_chain` (H33). Lines:
  - `PASS DR12 <inst>: <n> entities, <m> entries chained and verified`
  - `FAIL DR12 <inst>: <k> of <n> entities break (<code> ×<count>, …)`
  - `FAIL DR12 <inst>: the chain could not be read`
  Counts and codes only (H27). The SKIP exemption (no `journal_chain` in either copy) is unchanged; the `FAIL … the chain verifier is not in this drill` line goes.

## 8. The weekly head mail

Not built (the Principal, 2026-12-07; DECISIONS). It would attach as one more branch in `verify_chain` on `ok`, one outbox kind and one template; nothing in this ruling has to change to add it later.

## 9. H29 — the record and the RED line (seceng §9, taken by the lead and the Principal)

**The record.** The newest `ledger.chain_verified` `audit_event` per entity is the entity's last fully verified time. Only `app.verify_chain` writes it, and only on `ok` (§5.2), so a worker cannot forge it; it is in the database, so the drill and status read it as postgres. A break writes `ledger.chain_break` instead, never `chain_verified`. No new table: the event's `created_at` is the time.

**The reading.** `infra/ops/status/10_ledger.py`, projects `prod` and `staging`, through `ts.psql` (read-only session, as `07_revokes.py`). One line per project:
- `WAIT ledger <project> postgres is not running` when the container is down (as `05_backupdb.py`);
- `RED ledger <project> could not be read` on a psql error or unparseable output;
- `RED ledger <project> <k> of <n> live entities not verified in 8 days (oldest <stamp>)`: a live entity whose newest `ledger.chain_verified` is older than 8 days or missing, and that was created more than 8 days ago;
- `RED ledger <project> <b> live entities' last check found a break`, when an entity's newest chain event is `ledger.chain_break`;
- `OK ledger <project> <n> live entities verified, oldest <stamp> (<age>)`.

Counts and times only (H27). No entity ids or names in the line.

**Size.** One file of about 40 lines of Python, one query, five line forms. Five cases in `tests/infra/ops/test_status.py` with a faked `ctx.run`: fresh, stale, broken, unreadable, postgres down. Builder: devops-engineer. Nothing in the worker or the database beyond §5.2's writes.

**The pushed alert** is one Path B check, `polycarpic-<box>-ledger-verify` (period 7 days, grace 1 day). Root's host script pings it only after reading a fresh record; the worker never holds the URL. It waits for POLY-103's host timers. The lead records that deferral.

## 10. Notes for the lead

- **P3:** surfacing the `ledger.chain_break` notification in the UI (§5.6) is not built; it is a design-first follow-up unless the lead pulls it in.
- **P4:** the operator steps of §5.5 on staging before the merge (re-run provision for the new role and the new env file).

## 11. Conditions answered

| H | Answer |
|---|---|
| H1 | Adopted, §2 step 1; pgTAP privilege set includes poly_verify (SELECT). |
| H2 | Adopted; qa, in `ledger-chain-grants`. |
| H3 | Adopted, §2 step 3; existing texts. |
| H4 | Adopted, §2 step 1, §4.5. |
| H5 | Adopted, §4.1: six texts, two positives. |
| H6 | Adopted, §2 steps 2 and 5. |
| H7 | Adopted: the two new poly_journal functions return `trigger`; the backfill reuses `chain_entry` through a temporary trigger dropped in-file (§4.4), so no non-trigger poly_journal function exists after 0042. |
| H8 | Adopted, §4.2. |
| H9 | Adopted, §4.2: texts 23505 / 23514; P0002 kept. |
| H10 | Adopted; qa per deferred check (G1 balance, mirror, one import gate). |
| H11 | Adopted, §4.2 Order. |
| H12 | Adopted, §4.3, separate trigger `_15`; (e) adopted as a pin. |
| H13 | Adopted, §3.1 Seed. |
| H14 | Adopted, §3, §3.3. |
| H15 | Adopted, §3.1 Field. |
| H16 | Adopted: 22 columns, one exclusion (`created_txid`), `created_at` in. |
| H17 | Adopted, §3.1 text forms, §4.2 SET clauses. |
| H18 | Adopted, first option, §3.2. |
| H19 | Adopted. |
| H20 | Adopted (SHOULD): 100 random entries of 2–50 lines. |
| H21 | Adopted; `unknown_alg`, `downgrade`. |
| H22 | Adopted, §5.1 (adds `unknown_entity` as the non-target answer). |
| H23 | Adopted: one statement per entity plus REPEATABLE READ; no checkpoint. |
| H24 | Adopted: `verify-v1.sql` shares no code with `chain_entry`; vectors bind both. |
| H25 | Adopted, §5.4. |
| H26 | Adopted, §5.2 and §5.4; channel `OPERATOR_ALERT_EMAIL`; the 24 h owner-mail gate is added. |
| H27 | Adopted; entity name in the owners' mail only. |
| H28 | Adopted, §5.2–5.3. `verify_targets()` lists ids. |
| H29 | Adopted as seceng §9 reads it: the record and the RED status line here (§9); the Path B ping waits for POLY-103. |
| H30 | Adopted, §6. |
| H31 | Adopted, §4.4 (adds the table lock). |
| H32 | Adopted, §7; scope per lead O6. |
| H33 | Adopted, §7. |

## 12. Who builds what

| Builder | Paths |
|---|---|
| backend-lead | `packages/db/src/schema/ledger.ts`; `packages/db/migrations/0041_ledger_chain_tables.sql`, `0042_ledger_chain_rules.sql`, `meta/0041_snapshot.json`, `meta/0042_snapshot.json`, `meta/_journal.json`; `packages/db/sql/roles.sql`, `packages/db/sql/definers.json`; `packages/db/src/migrate.ts`, `migrations-check.ts`, `jobs.ts`; `packages/ledger/chain/ENCODING.md`, `verify-v1.sql`; `packages/ledger/src/chain.ts`, `index.ts`; `packages/mail/src/**` (`ledgerChainBreakMail`, `ledgerVerifyAlertMail`); `packages/config/src/registry.ts`, `check.ts`, `index.ts`; `apps/worker/src/jobs/ledger-verify.ts`, `index.ts`, `mail.ts`; `apps/worker/src/main.ts`; `infra/postgres/gate-check.sql` (definers + `member_want`). |
| devops-engineer | `infra/backup/restore-lib.sh`; `infra/drill.sh`; `infra/ops/status/10_ledger.py`; `infra/provision.sh`; `infra/compose/staging.yml`, `infra/compose/prod.yml`; compose policy files as needed (`infra/deploy/compose-allow.json`, `infra/lint/policy.json`); `docs/INFRA/**`. |
| qa-engineer | `packages/ledger/chain/vectors.json`; `packages/ledger/src/chain-vectors.test.ts`, `chain.test.ts`; `tests/db/ledger-chain.test.ts`, `ledger-chain-verify.test.ts`, `ledger-chain-backfill.test.ts`, `ledger-chain-grants.test.ts`, `ledger-chain-text.test.ts` (verify-v1 text identity), `drill-trigger-list.test.ts`; `tests/db/pgtap/15_ledger_chain.sql`; `infra/ci/changes.mjs` (`DB_AREAS`); `apps/worker/src/jobs/ledger-verify.test.ts`, `jobs.test.ts`; `tests/config/check-config.test.ts`; `tests/infra/backup/drill.test.ts`, `ledger-check.test.ts`, `ledger-seed.ts`; `tests/infra/ops/test_status.py` (status item); and the existing suites §13 names. |

## 13. Guards that will trip

- **Snapshots and lists:** `tests/db/helpers/grants.ts` (new grants for poly_journal, poly_verify, poly_app, poly_purge, poly_worker EXECUTE); `packages/db/sql/definers.json` + `tests/db/helpers/definers.ts` + `tests/layers/revoked-names.test.ts` (4 new definers: `chain_entry`, `journal_line_chain_guard`, `verify_targets`, `verify_chain`); `gate-check.sql` and `tests/db/gate-check-membership.test.ts` (poly_verify membership).
- **Roles:** pgTAP `01_roles.sql`, `03_role_hygiene.sql`.
- **Counter and columns:** `ledger-append-only`, `ledger-numbering`, `ledger-tables`, `ledger-rules`, `ledger-migration`, `custodial-seed`, `custodial-backfill`, `posting-schema`, `matrix`; pgTAP `04_tenancy.sql`, `11_poly_app_grants.sql`.
- **Drill:** `tests/infra/backup/drill.test.ts`, where the DR12 tripwire cases at `:271-287` invert and the count at `:84` changes; `ledger-check.test.ts:70,76`; `ledger-seed.ts`.
- **Worker and config:** `apps/worker/src/jobs/jobs.test.ts`, `tests/config/check-config.test.ts`.
- **Not tripped:** `poly/journal-sql-in-ledger`. `jobs.ts` names only functions, and `verify-v1.sql` is a `.sql` file. The rule's table list does not gain `journal_chain` this loop: `head()` lives in `packages/ledger`, which the rule allows.

## 14. Assertions that would pass a wrong build (for qa)

1. "A chain row exists after posting." This passes a chain fired before the lines. Assert the hash equals a vector computed by the TS reference.
2. Vectors generated by running the SQL. That is circular; the expected values come from the test-only TS encoder.
3. Fault tests that never check the fault landed (an UPDATE under disabled triggers hitting 0 rows). Assert the changed row first.
4. "verify returns ok on a clean ledger" alone. This passes an always-ok verifier. Each fault asserts its exact code and journal number: description edit → `hash_mismatch` N; line amount → `hash_mismatch` N; two entries' numbers swapped → `chain_orphan` at the lower; last entry and its chain row deleted, counter left → `head_mismatch` at the old head.
5. A late-line test with lines from another transaction. That hits `journal entry <id> is posted` (`_10`), not the new guard. Same transaction, assert `is chained`.
6. A settings test run under UTC/ISO only. Post and verify under `SET TimeZone 'Pacific/Chatham'` and `SET DateStyle 'SQL, DMY'`.
7. A backfill tested on an empty ledger only. Migrate to 0040, plant entries in two entities (one with a correction), then apply 0041–0042. Assert every link verifies, and that a planted unbalanced entry aborts with `chain backfill: the ledger is not consistent (lines)`.
8. A trigger-list test that counts to 56. Assert set equality with `pg_trigger`, both directions.
9. A verify-text test comparing the file to itself, or to the migration file. Compare it to `pg_get_functiondef('app.verify_chain(uuid)'::regprocedure)` on a migrated database.
10. An H27 canary checked in the mail only. Check log lines, `audit_event.payload`, `notification.payload`, `mail_outbox.payload` and the operator mail body.
11. A counter-guard test with only the stamp positive. The head-only step must pass and each of the six refusals must fire alone.
12. A `head()` "no oracle" test with an unknown id only. Compare a non-member's real entity with an unknown id, identical (null).
13. An operator-alert test that checks a mock mailer was called. Also check that check-config refuses staging and production without `OPERATOR_ALERT_EMAIL`.
14. A grants test that only shows poly_app cannot run `verify_chain`. Also show poly_worker gets 42501 on SELECT from each journal table, and that `verify_chain` writes only its three tables and kinds.
15. A test that the owner mail gate holds, with one run. Two runs within 24 h give two `audit_event` rows and one mail per owner.
