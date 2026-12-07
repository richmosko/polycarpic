---
kind: review
issue: POLY-109
sub-issue: POLY-109b
author: architect
base: 205a0c70
status: ruling (conditions at 43a02e6b, lead decisions at 9e575841 and 5b5f0513, Principal's at cf0226f6, seceng review R1–R10 at 205a0c70)
---
# POLY-109 ruling: ledger hash chain, verifier, drill

Sources: POLY-109 criteria and the team-lead comments (drill list; O6/O7 @ c547f8a3; H28, operator address, DR12 @ 9e575841); seceng conditions H1–H33 and §9 (`seceng-conditions.md` @ 43a02e6b); the Principal's decisions (issue comment and DECISIONS 2026-12-07 @ cf0226f6); the lead's picks on P1–P4 (@ 5b5f0513) and on the review; seceng's ruling review R1–R10 (`seceng-ruling-review.md` @ 205a0c70), all ten adopted; my inventory (`architect-inventory.md` @ 9043799d). Every H is adopted; §11 answers each by id. Nothing in this ruling waits on a decision. Numbers are counted against the tree at 9e575841: migrations end at `0040_posting_rules.sql`; the catalog holds 51 ENABLE ALWAYS triggers (50 on `public`, 1 on `app`); `LEDGER_TRIGGERS` lists 20.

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

The spec lives at **`packages/ledger/chain/ENCODING.md`**, the field list at **`packages/ledger/chain/fields-v1.json`**, the vectors at **`packages/ledger/chain/vectors.json`**, the verifier SQL at **`packages/ledger/chain/verify-v1.sql`**. The text below is normative; the builder copies it into ENCODING.md.

`fields-v1.json` is the one machine-readable field list (R3): `{"journal_entry": {"encoded": ["entity_id", "journal_number", "id", "posting_date", "description", "actor_kind", "actor_id", "reverses_entry_id", "replaces_entry_id", "source_ref", "created_at"], "excluded": {"created_txid": "internal transaction id; not a fact of the entry"}}, "journal_line": {"encoded": ["line_no", "id", "entry_id", "entity_id", "account_id", "currency", "native_amount", "base_amount", "fx_rate", "memo"], "excluded": {}}}`. Array order is encoding order (E2–E12, L1–L10). ENCODING.md points to it and does not restate it; the TS reference encoder and the catalog test both parse it.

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

### 4.3 Late-line guard (H12, R2)

`app.journal_line_chain_guard()` is a poly_journal definer, attached as trigger `journal_line_15_chain_guard`. It sorts after `journal_line_10_open_entry`, so a non-manager gets `journal_line`'s RLS text from `_10` first.

The lookup is `SELECT 1 FROM public.journal_chain WHERE entity_id = NEW.entity_id AND entry_id = NEW.entry_id`. Limited to the line's own entity, as `_10` is, it gives no oracle on another entity's entries: a line naming another entity's entry falls through to the composite FK (23503).

If the row exists, the line is refused with `journal entry <id> is chained` (42501). Otherwise the function NFC-normalises `memo` and returns NEW.

### 4.4 Backfill (H31, R1, R7, lead O7), in 0042, one transaction

**The reading role is poly_journal.** FORCE RLS applies to the owner, and `poly_owner` has no policy on the journal tables, so it would read zero rows. poly_journal sees every row through its existing `USING (true)` SELECT policies: `journal_entry_journal_select`, `journal_line_journal_select` and `counter_journal_select` (0034:42–44), and `journal_chain_journal_select` (§2 step 1). The live-entity test needs `entity`, which poly_journal does not read. It gets the read 0034:293–299 used, granted and dropped inside this file: `GRANT SELECT (id, purged_at) ON public.entity TO poly_journal` and policy `entity_chain_backfill … FOR SELECT TO poly_journal USING (purged_at IS NULL)`.

1. As poly_owner: `LOCK TABLE public.journal_entry, public.journal_line IN SHARE ROW EXCLUSIVE MODE`, before anything is read, so no posting commits between the backfill's snapshot and step 8's trigger.
2. As poly_owner: create the table `app.chain_backfill (id uuid NOT NULL, entity_id uuid NOT NULL)`. It is a regular table, not TEMP, because no role holds TEMP (R7). `REVOKE ALL … FROM PUBLIC`; `GRANT INSERT` to poly_journal. Attach a non-deferred AFTER INSERT row trigger `chain_backfill_50_chain` running `app.chain_entry()`. Grant the temporary `entity` read above.
3. `SET ROLE poly_journal`. Consistency check: every entry has ≥ 2 lines and sums to zero; numbers per entity are `1..N` without a gap; every live entity has a counter and `last_number = N`. Any failure raises `chain backfill: the ledger is not consistent (<check>)`, with `<check>` one of `lines`, `numbering`, `counter` (23514), and the migration aborts.
4. Still as poly_journal, seed every counter (`head_hash` NULL → seed; §4.1 rule 1).
5. Still as poly_journal, a loop inserts `(id, entity_id)` into `app.chain_backfill` for each entry, ordered by `entity_id, journal_number`. Each insert chains one entry with the same function new postings use; the H9 order check makes a misordered backfill fail.
6. **Postcondition** (R1), still as poly_journal. Unless every live entity's counter has `head_number = last_number`, and `count(*)` of `journal_chain` equals `count(*)` of `journal_entry`, raise `chain backfill: the chain does not cover the ledger` (23514); the migration aborts. A backfill whose reads saw no entries fails here: the counters it can read still carry `last_number = N`.
7. `SET ROLE poly_owner`. Drop the trigger, the table, the temporary policy and grant; `head_hash` SET NOT NULL.
8. Create the triggers of §2 step 7.
9. **Cleanup assertion** (R7): unless `to_regclass('app.chain_backfill') IS NULL`, and every `pg_trigger` row whose `tgfoid` is `app.chain_entry()` has `tgrelid = 'public.journal_entry'::regclass`, raise `chain backfill: cleanup incomplete` (P0001).

Correct on an empty ledger: steps 3–6 pass with nothing to do. Correct on a populated one. What the backfill vouches for: nothing earlier than itself (seceng writes that into SECURITY, S-O2).

### 4.5 Purge order (H4)

`app.purge_entity` is not built (§3.4). When it is: after the tombstone and the `entity.purged` event (which records the final head `{head_number, head_hash}`), delete `journal_chain` before `journal_entry`, since its FK points there. ARCH §3.4's order is updated now.

## 5. The verifier

### 5.1 `verify-v1.sql` (H22, H23, H24, R8)

One SELECT with one parameter, `$1` (an entity id, uuid), and no trailing semicolon. It reads only `public.entity`, `public.entity_journal_counter`, `public.journal_entry`, `public.journal_line`, `public.journal_chain` and `pg_catalog` built-ins, and never calls an `app.` function.

**The filter comes first (R8, the lead's pick).** Every base-table read is filtered on the entity: `entity.id = $1`, `entity_id = $1` on the counter, entries and chain, and lines through their entry. No whole-ledger scan sits under a window function. Output: one row for a live entity, `entity_id uuid, verdict text, journal_number bigint, entries bigint`; no row for an unknown or tombstoned id.

**Full recompute (H23), no checkpoint.** It is set-based, with no recursion. Each link is recomputed from its **stored** `prev_hash`. Separately, each `prev_hash` is compared with the previous stored `entry_hash`, or the seed for link 1. Together that is a full recompute from the seed.

**Break codes (H22),** fixed. The verdict is the first that applies:
1. `no_counter`.
2. The link codes, at the lowest journal number among them. Ties go in this order:
   - `entry_unchained`: an entry with no chain row;
   - `chain_orphan`: a chain row with no entry, naming an entry of another entity, or with a different journal number;
   - `number_gap`: numbers are not `1..N`;
   - `unknown_alg`: `alg_version <> 1`;
   - `downgrade`: a version lower than an earlier link's;
   - `prev_mismatch`;
   - `hash_mismatch`.
3. `head_mismatch`, reported at `head_number`: `head_number <> N` or `<> last_number`, or `head_hash` ≠ link N's hash, or ≠ the seed when N = 0.
4. Otherwise `ok`.

`journal_number` is null for `ok` and `no_counter`.

**Cost (R8): one call on 5 entities × 10 000 entries, `(unmeasured)`.** qa measures it on that seeded ledger against the worker's 60 s statement timeout and records the result in the red-run notes. Over 60 s is a finding back to me before the build closes. It is not a reason to raise the timeout.

### 5.2 `app.verify_chain(uuid)` and `app.verify_targets()` (H25–H28, R4, R6)

Both are SECURITY DEFINER, owned by **poly_verify**, with the same `SET` clauses as §4.2. EXECUTE is revoked from PUBLIC and granted to poly_worker only. poly_verify is new: NOLOGIN, NOBYPASSRLS, granted to poly_migrator `INHERIT FALSE, SET TRUE`.

**`verify_targets() RETURNS SETOF uuid`** returns the ids of live entities and nothing else. This hands poly_worker a list it cannot read today. Ids carry no content, and seceng recorded the reach as accepted.

**`verify_chain(p_entity uuid) RETURNS TABLE (verdict text, journal_number bigint, entries bigint)`** is plpgsql.
- Its body embeds `verify-v1.sql` byte for byte, between the markers `-- BEGIN packages/ledger/chain/verify-v1.sql` and `-- END packages/ledger/chain/verify-v1.sql`, as `SELECT v.verdict, v.journal_number, v.entries INTO … FROM (<file>) v`. Inside a plpgsql body `$1` is `p_entity`, so the file needs no edit.
- That is one statement, so one snapshot (H23). The worker also opens each call's transaction REPEATABLE READ.

In order:

1. No row (an unknown or tombstoned entity): return `('unknown_entity', NULL, 0)` and write nothing.
2. **Gates first (R4).** Read, before any insert of this call:
   - `v_recent_same`: whether a `ledger.chain_verified` (for `ok`) or `ledger.chain_break` (for a break) event for the entity exists in the past hour;
   - `v_mailed`: whether a `ledger.chain_break` event exists in the past 24 h.
3. `ok`: unless `v_recent_same` (R6: at most one per entity per hour), insert one `audit_event` with `actor 'system'`, `kind 'ledger.chain_verified'`, `entity_id`, and payload `{"entries": n, "head_number": n}`.
4. A break code:
   - Unless `v_recent_same`, insert one `audit_event` `ledger.chain_break`, with payload `{"code", "journal_number", "entries"}`.
   - Then, unless `v_mailed`, write to each owner one `notification` (`kind 'ledger.chain_break'`, payload `{"entity_id", "code", "journal_number"}`) and one `app.mail_outbox` row (`kind 'ledger_chain_break'`, `to_address` the owner's `user.email`, payload `{"entity_id", "entity_name", "code", "journal_number"}`).
   - Because the 24 h gate was read before this call's event, the first break mails and a second within 24 h does not. A restart loop cannot mail owners on every start.
5. Return the verdict. There is no other write (H28).

Flooding (R6): a looping worker can make reads only. It adds at most two `audit_event` rows per entity per hour, and owner mail at most once per entity per 24 h. The H29 record keeps its meaning at one-hour granularity.

### 5.3 poly_verify's reach (H28), every grant column-exact with a `TO poly_verify` policy

- SELECT on `journal_entry`, `journal_line`, `journal_chain`, `entity_journal_counter` (USING true).
- SELECT `(id, name, purged_at)` on `entity` (USING true).
- SELECT `(entity_id, user_id, role)` on `membership` USING `role = 'owner'`.
- SELECT `(id, email)` on `user` USING an owner membership exists.
- SELECT `(entity_id, kind, created_at)` on `audit_event` USING `kind IN ('ledger.chain_break', 'ledger.chain_verified')`.
- INSERT `(entity_id, actor, kind, payload)` on `audit_event`, WITH CHECK `actor = 'system' AND entity_id IS NOT NULL AND kind IN ('ledger.chain_break', 'ledger.chain_verified')`. `actor_user_id` and `subject_user_id` are not granted (R5).
- INSERT `(entity_id, recipient_user_id, kind, payload)` on `notification`, WITH CHECK `kind = 'ledger.chain_break'` AND an owner `membership` row exists for `(entity_id, recipient_user_id)` (R5).
- INSERT `(user_id, kind, to_address, payload)` on `app.mail_outbox`, WITH CHECK `kind = 'ledger_chain_break'` AND `to_address = (SELECT u.email FROM public."user" u WHERE u.id = user_id)` AND an owner `membership` row exists with `m.user_id = user_id AND m.entity_id::text = payload ->> 'entity_id'` (R5; compared as text, so a bad payload matches nothing and never raises).
- USAGE on schemas `public` and `app`; plpgsql.

Role registration (every list that names the seven definer owners): `packages/db/sql/roles.sql` (creation, plpgsql, membership, default privileges, schema usage), `packages/db/src/migrate.ts` (both lists), `packages/db/src/migrations-check.ts` `DEFINER_OWNERS` (7 → 8), `infra/postgres/gate-check.sql` `member_want`, pgTAP `01_roles.sql` and `03_role_hygiene.sql` ("seven" → "eight").

### 5.4 The worker job

`apps/worker/src/jobs/ledger-verify.ts`, in `buildJobs` as `ledger.verify`, `everyMs` 7 × 24 × 60 MINUTE (604 800 000, under setInterval's 2³¹−1 cap). It runs at worker start too, as every job does. Per run:

1. `verifyTargets()`; a failure fails the run whole.
2. Per entity, `verifyChain(id)` in its own REPEATABLE READ transaction with a 60 s statement timeout (unmeasured). A throw counts the entity `unreadable` (H25); the run goes on.
3. Log `ledger_verify.run` with `{live, ok, broken, unreadable}` only (H27, C-33).
4. If `broken + unreadable > 0`, or step 1 failed: one operator mail through the mailer, to `OPERATOR_ALERT_EMAIL`, subject `Polycarpic SEV1: ledger chain check failed`, body the counts and per entity `entity id, verdict, journal number` (no names), idempotency key `ledger-verify-<run start ISO>`. No mailer (development): log only.

Wrappers `verifyTargets()` and `verifyChain(id)` go in `packages/db/src/jobs.ts`; their SQL names no journal table, so `poly/journal-sql-in-ledger` is not touched.

### 5.5 Operator address (lead decision, R10)

**`OPERATOR_ALERT_EMAIL`** is set in `packages/config/src/registry.ts` as `{ var: 'OPERATOR_ALERT_EMAIL', services: ['worker'], required: false, shape: 'line', secret: false }`. `check.ts` refuses a staging or production worker in two cases:
- the variable is missing or empty: `add('OPERATOR_ALERT_EMAIL', 'not_set', 'OPERATOR_ALERT_EMAIL is not set')`;
- the value is not exactly one address: `add('OPERATOR_ALERT_EMAIL', 'invalid', 'OPERATOR_ALERT_EMAIL must be one email address')`.

The `line` shape already refuses CR and LF.

The address lives only in a root-owned env file that the worker reads at start. It is never stored in the database, so no row a login role can write can redirect the operator's copy (seceng §9). It is delivered the way MAIL_FROM is:
- `provision.sh --stage host` gains `--alert-email <addr>` and writes `/etc/polycarpic/<project>-alert.env`.
- That file is listed in the worker's `env_file` only, with **`required: true`** (`infra/compose/staging.yml`, `prod.yml`).
- devops confirms which compose-policy files must admit it.

**Failure at deploy (R10)** — the runbook (`docs/INFRA`) carries these four with their texts:

| Missing or wrong | Where it stops | Text (assert by code; the compose and deployer wording is devops-measured on the pinned Compose) | 0042 applied? |
|---|---|---|---|
| `poly_verify` role | `migrate`, before any migration | `roles missing (run sql/roles.sql as a superuser): poly_verify` (`roles-missing`) | No. All pending migrations share one transaction; the previous release keeps running. |
| Alert env file | compose render, before `migrate` | compose's `env file /etc/polycarpic/<project>-alert.env not found` | No. |
| Value invalid | worker start (check-config) | `OPERATOR_ALERT_EMAIL must be one email address` (`invalid`) | **Yes.** `migrate` has run; the rollback runs the previous image on the new schema. The chain trigger works with any app version, and the old worker does not verify. |
| File present, variable empty | worker start (check-config) | `OPERATOR_ALERT_EMAIL is not set` (`not_set`) | **Yes**, as above. |

**Operator steps before the merge.** The Principal runs these (P4):
- re-run provision on staging `--stage host … --alert-email <addr>`;
- re-run `--stage database --project staging`, which applies `roles.sql` and creates `poly_verify`.

The same two run on prod before the first prod release that carries 0042.

### 5.6 What is not built here

The notification row is written and tested. It is not shown: `app.my_notices()` returns invitation kinds only. Showing it is a design-first follow-up on POLY-189 (P3, decided).

## 6. `head(tx, entityId)` (H30)

`packages/ledger/src/chain.ts`, exported from `@poly/ledger`: `head(tx, entityId): Promise<{ journalNumber: string; entryHash: string; algVersion: number } | null>`. One query under the caller's RLS: the counter row joined to the `journal_chain` row at `(entity_id, head_number)`. It returns null when there is no row (non-member or unknown id: the same null) or `head_number = 0`. `entryHash` is 64 lowercase hex. It is the head ARCH calls `ledger.head(entity)`.

## 7. The drill (H32, H33, lead O6 and S-O5)

- **`LEDGER_TRIGGERS`** becomes schema-qualified, `<schema>.<table>:<trigger>`, read with `to_regclass('<schema>.<table>')` (a missing table reads `absent`, no longer an unreadable L4). Contents: the 50 `public` ENABLE ALWAYS triggers now in the catalog, `app.job_grant:job_grant_91_no_truncate`, and the 5 this loop adds (`journal_chain_05_refuse`, `journal_chain_90_append_only`, `journal_chain_91_no_truncate`, `journal_entry_50_chain`, `journal_line_15_chain_guard`): **56**. The PASS text reads `56 ledger triggers armed` (the tests pin 20 at `drill.test.ts:84`, `ledger-check.test.ts:70,76`).
- **Catalog test** (`tests/db/drill-trigger-list.test.ts`, new, needs a `DB_AREAS` entry): on a freshly migrated database, the set of `(schema.table, tgname)` with `tgenabled = 'A'` and not internal, in schemas `public` and `app`, equals the list parsed from `restore-lib.sh`. Set equality, not a count. The exclusion list is empty.
- **DR12**: one line per restored instance (`need` 2, as DR9). As `postgres` it runs `SET TimeZone = 'UTC'; SET DateStyle = 'ISO, YMD';`, then `PREPARE dr12(uuid) AS <verify-v1.sql read from the checkout, $HERE/../packages/ledger/chain/verify-v1.sql>`, then one `EXECUTE dr12('<id>')` per live entity. It never calls the restored database's `app.verify_chain` (H33). Lines:
  - `PASS DR12 <inst>: <n> entities, <m> entries chained and verified`
  - `FAIL DR12 <inst>: <k> of <n> entities break (<code> ×<count>, …)`
  - `FAIL DR12 <inst>: the chain could not be read`
  - `FAIL DR12 <inst>: the chain could not be read (verifier file missing)` when the file is absent or unreadable, checked before any psql call, never a shell error (R9)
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

## 10. Decided (5b5f0513)

- **P1:** no head mail (§8).
- **P2:** the status item ships; the alert half is deferred to POLY-103 (§9).
- **P3:** the break notification is written and tested here; showing it is a design-first follow-up on POLY-189 (§5.6).
- **P4:** the Principal runs §5.5's provision steps on staging before the merge.
- **Build-review notes (seceng N2):** the stamp (§2 step 5) differs from 0040's latest definition only by the two `normalize` lines, and `refuse_journal_row()` keeps every existing branch, the purge exception included. The builder states both diffs in the build hand-off.

## 11. Conditions answered

| H | Answer |
|---|---|
| H1 | Adopted, §2 step 1; pgTAP privilege set includes poly_verify (SELECT). |
| H2 | Adopted; qa, in `ledger-chain-grants`. |
| H3 | Adopted, §2 step 3; existing texts. |
| H4 | Adopted, §2 step 1, §4.5. |
| H5 | Adopted, §4.1: six texts, two positives. |
| H6 | Adopted, §2 steps 2 and 5. |
| H7 | Adopted: the two new poly_journal functions return `trigger`. The backfill reuses `chain_entry` through a trigger dropped in-file, and the file asserts the drop (§4.4 step 9, R7). |
| H8 | Adopted, §4.2. |
| H9 | Adopted, §4.2: texts 23505 / 23514; P0002 kept. |
| H10 | Adopted; qa per deferred check (G1 balance, mirror, one import gate). |
| H11 | Adopted, §4.2 Order. |
| H12 | Adopted, §4.3: separate trigger `_15`, lookup scoped to the line's entity (R2). (e) is adopted as a pin. |
| H13 | Adopted, §3.1 Seed. |
| H14 | Adopted, §3, §3.3. |
| H15 | Adopted, §3.1 Field. |
| H16 | Adopted: 22 columns, one exclusion (`created_txid`), `created_at` in. The lists are in `fields-v1.json`, and the catalog test is in `ledger-chain-text.test.ts` (R3). |
| H17 | Adopted, §3.1 text forms, §4.2 SET clauses. |
| H18 | Adopted, first option, §3.2. |
| H19 | Adopted. |
| H20 | Adopted (SHOULD): 100 random entries of 2–50 lines. |
| H21 | Adopted; `unknown_alg`, `downgrade`. |
| H22 | Adopted, §5.1 (adds `unknown_entity` as the non-target answer). |
| H23 | Adopted: one statement per entity, filtered on the entity first, plus REPEATABLE READ; no checkpoint. The cost is measured by qa (R8). |
| H24 | Adopted: `verify-v1.sql` shares no code with `chain_entry`; vectors bind both. |
| H25 | Adopted, §5.4. |
| H26 | Adopted, §5.2 and §5.4; the channel is `OPERATOR_ALERT_EMAIL`. The 24 h owner-mail gate is read before this call's event (R4). |
| H27 | Adopted; entity name in the owners' mail only. |
| H28 | Adopted, §5.2–5.3. The WITH CHECKs pin actor, recipient and address (R5); events are capped at one per entity per kind per hour (R6); `verify_targets()` lists ids. |
| H29 | Adopted as seceng §9 reads it: the record and the RED status line here (§9); the Path B ping waits for POLY-103. |
| H30 | Adopted, §6. |
| H31 | Adopted, §4.4: poly_journal reads, and the postcondition aborts with `chain backfill: the chain does not cover the ledger` (R1). The table lock is added. |
| H32 | Adopted, §7; scope per lead O6. |
| H33 | Adopted, §7: a prepared statement per entity, and a missing file is a FAIL line (R9). |

## 12. Who builds what

| Builder | Paths |
|---|---|
| backend-lead | `packages/ledger/chain/fields-v1.json`; `packages/db/src/schema/ledger.ts`; `packages/db/migrations/0041_ledger_chain_tables.sql`, `0042_ledger_chain_rules.sql`, `meta/0041_snapshot.json`, `meta/0042_snapshot.json`, `meta/_journal.json`; `packages/db/sql/roles.sql`, `packages/db/sql/definers.json`; `packages/db/src/migrate.ts`, `migrations-check.ts`, `jobs.ts`; `packages/ledger/chain/ENCODING.md`, `verify-v1.sql`; `packages/ledger/src/chain.ts`, `index.ts`; `packages/mail/src/**` (`ledgerChainBreakMail`, `ledgerVerifyAlertMail`); `packages/config/src/registry.ts`, `check.ts`, `index.ts`; `apps/worker/src/jobs/ledger-verify.ts`, `index.ts`, `mail.ts`; `apps/worker/src/main.ts`; `infra/postgres/gate-check.sql` (definers + `member_want`). |
| devops-engineer | `infra/backup/restore-lib.sh`; `infra/drill.sh`; `infra/ops/status/10_ledger.py`; `infra/provision.sh`; `infra/compose/staging.yml`, `infra/compose/prod.yml`; compose policy files as needed (`infra/deploy/compose-allow.json`, `infra/lint/policy.json`); `docs/INFRA/**`. |
| qa-engineer | `packages/ledger/chain/vectors.json`; `packages/ledger/src/chain-vectors.test.ts`, `chain.test.ts`; `tests/db/ledger-chain.test.ts`, `ledger-chain-verify.test.ts`, `ledger-chain-backfill.test.ts`, `ledger-chain-grants.test.ts`, `ledger-chain-text.test.ts` (verify-v1 text identity; the column catalog against `fields-v1.json`, R3), `drill-trigger-list.test.ts`; `tests/db/pgtap/15_ledger_chain.sql`; `infra/ci/changes.mjs` (`DB_AREAS`); `apps/worker/src/jobs/ledger-verify.test.ts`, `jobs.test.ts`; `tests/config/check-config.test.ts`; `tests/infra/backup/drill.test.ts`, `ledger-check.test.ts`, `ledger-seed.ts`; `tests/infra/ops/test_status.py` (status item); and the existing suites §13 names. |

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
16. A backfill test whose planted ledger the migration could read anyway. Also drop `journal_entry_journal_select` before applying 0042 to a populated ledger, and assert the abort `chain backfill: the chain does not cover the ledger` (R1).
17. A late-line oracle test that names a nonexistent entry. Name another entity's **chained** entry as a manager of the first, and assert 23503 from the FK, not `is chained` (R2).
18. A column-catalog test against a list typed into the test. It must parse `fields-v1.json`, and the test must go red when a column is added to either table in a scratch migration (R3).
19. A WITH CHECK test that only runs `verify_chain`. As `SET ROLE poly_verify`, insert directly each of: `actor` ≠ `'system'`; a notification to a non-owner; an outbox row whose `to_address` is not the user's email; an outbox row whose payload names an entity the user does not own. Each is refused (R5).
20. A flooding test with one call. Call `verify_chain` twice within the hour on a clean entity and assert one `ledger.chain_verified` row (R6).
21. The R8 timing on a small ledger. Seed 5 entities × 10 000 entries, time one call, and record the figure.
22. DR12 with the file present only. Move `verify-v1.sql` away and assert the `(verifier file missing)` FAIL line and no shell error (R9).
23. A cleanup assertion never shown to fire. Leave `app.chain_backfill` in a scratch copy of 0042 and assert `chain backfill: cleanup incomplete` (R7).

## Addenda

Addendum 1 is seceng's §14.16 correction, recorded on the issue.

### Addendum 2 — §5.5 deploy failures and operator steps, corrected against the deploy code (devops-109)

This is the text first pushed at 206e04f2. The file form is decided: form A (lead, issue @ 5eb88cd8).

Read at `infra/ops/lib/deployer.py` `_apply`, lines 901–921. This addendum replaces §5.5's failure table and its "Operator steps before the merge".

The deployer runs `check-config` for each app service, then `migrate --plan`, before any migration. A refusal of either quarantines the digest for good, so a fix needs a new build.

| Missing or wrong | Where it stops | What the deployer reports | 0042 applied? |
|---|---|---|---|
| `poly_verify` role, on a box that already has a release | `migrate --plan` exits 2 | `plan-diverged`. The `roles missing … poly_verify` text goes only to the one-off's stderr, which the deployer drops. `roles-missing` is the first-deploy reading only. | No |
| Alert env file never written | compose render, before `check-config` | `render-env`; the release is **not** quarantined, so writing the file lets the next poll deploy. Compose's missing-file sentence was read on Compose 5.8.1, not the 5.7.1 pin, so tests assert the refusal reason (`render-env`) and the file path, never the full sentence. | No |
| Value invalid | `check-config` for worker, before `migrate --plan` | `check-config` (worker log: `OPERATOR_ALERT_EMAIL must be one email address`, code `invalid`) | No |
| File present, variable empty | `check-config` for worker, before `migrate --plan` | `check-config` (worker log: `OPERATOR_ALERT_EMAIL is not set`, code `not_set`) | No |

**No case leaves 0042 applied under the previous image.** Every one fails closed with the running release untouched.

**Operator steps before the merge**, in this order. The Principal runs them (P4); devops writes the commands in the runbook.

1. Stop the staging deploy timer. It stays stopped until this merge's `main` build is green, and no other merge lands in that window. Once `roles.sql` creates `poly_verify`, any older image's exact-membership check reads `plan-diverged` and quarantines that release.
2. Install the new ops bundle (`infra/ops/install.sh`). The installed guard policy pins each service's `env_file` list, and the bundle carries `--alert-email` and the `roles.sql` with `poly_verify`.
3. Run `provision --stage host … --alert-email <addr>`, which writes `/etc/polycarpic/staging-alert.env`.
4. Run `provision --stage database --project staging`.

Prod repeats steps 2–4 before the first prod release that carries 0042, with prod's deploy held the same way.

**No rollback across this release** (INFRA §8.15). It is the first release after a pinned-list change, so the new policy refuses the previous release's render, automatic or by hand, as `guard-env`. Staging holds synthetic data; prod has no release yet. Recorded, not changed here.

**File form (decided, A):** `staging-alert.env` and `prod-alert.env`, i.e. `<project>-alert.env` with the literal project name, listed in the worker's `env_file` only. Passed over: B, a second line in the existing mail env file. B keeps rollback, but an unset address there quarantines the release for good, and it puts the address in front of auth as well.

**DR12 FAIL text, ASCII only** (devops-109). The drill's `res` filter turns non-ASCII into `?`, so §7's multiplication sign is replaced. Exact line: `FAIL DR12 <inst>: <k> of <n> entities break (<code> x<count>, <code> x<count>)`. Codes are sorted by byte order, each appears once with its count of broken entities, and they are joined by `, `. Example: `FAIL DR12 base: 2 of 3 entities break (hash_mismatch x1, head_mismatch x1)`. qa asserts the whole line, and that it contains no byte above 0x7F.

### Addendum 3 — §5.3 user read, the reference encoder, the §9 status lines

seceng's file calls part (a) "A1"; A1 and addendum 3(a) are the same thing.

**(a) poly_verify's read of `user`** — a deviation from §5.3's policy form (backend-109; seceng, `seceng-ruling-review.md` @ 871b7815, "Ruling on the two options", option 1).

`public."user"` has no row security (the BetterAuth table, C-13 exemption), so §5.3's "USING an owner membership exists" cannot be a policy. It is replaced by a column grant only: `GRANT SELECT (id, email) ON public."user" TO poly_verify`. There is no policy and no RLS change. MUST:
1. The privilege pin asserts poly_verify holds exactly `SELECT (id, email)` on `user` and nothing else there.
2. `verify_chain` reads `user` only in a join through an owner `membership` row of `p_entity`.
3. §14.19's outbox refusals are built as ruled.
4. The build hand-off names this as addendum 3(a) / seceng's A1 to §5.3.

**(b) Where the reference encoder lives** (qa-109, red slice at 699d8c7c). The TypeScript reference encoder is `tests/db/helpers/chain-encoder.ts`, shared by the db tests and the vector test. It is not inside `chain-vectors.test.ts` as §3.3 words it.

H24 holds with this placement. The file imports only `node:crypto`, `node:fs`, `node:path` and `node:url`, and reads one data file, `packages/ledger/chain/fields-v1.json`, which R3 already has it parse. It shares no code with `app.chain_entry()` or `verify-v1.sql`, both SQL, which encode their field order themselves. The vectors bind all three, and the catalog test binds `fields-v1.json` to the tables. Condition kept: nothing outside `tests/` imports it, and it never reads a `.sql` file.

**(c) The §9 status lines** (devops-109). `polycarpic-ops status` cuts at 80 columns, which leaves 56 characters of detail.

One line per project. When several conditions hold, the first in this order wins: WAIT, unreadable, break, stale, OK.

The detail texts replace §9's:
- `postgres is not running` (WAIT)
- `could not be read` (RED)
- `<b> live entities' last check found a break` (RED)
- `<k> of <n> not verified in 8 days (oldest <stamp>)` (RED); an entity never verified makes it `oldest never`
- `<n> entities verified, oldest <stamp> (<age>)` (OK)
- `<n> entities verified, none checked yet` (OK), when no entity has a record and none is older than 8 days

qa asserts each form's length is at most 56 characters with the widest values: 3-digit counts, the `stamp()` and `age()` outputs.

### Addendum 4 — §5.1 `number_gap`: which journal number it reports (backend-109)

`number_gap` reports the first **missing** number. Order the entity's entries by `journal_number`; the reported number is the first position k (1-based) whose entry's number is not k, i.e. k itself.

- Entries 1, 3 (2 gone): `number_gap` at 2.
- Entries 2, 3 (1 gone): `number_gap` at 1.
- Entries 1, 2, 2: `number_gap` at 3, since position 3 holds 2. A duplicate cannot be stored under the unique key, so this case is reached only through a superuser edit.

§5.1's rule is unchanged: the verdict is the link code at the lowest journal number. With 1, 3, entry 3's `prev_mismatch` sits at 3 and `number_gap` at 2 wins. qa's fault test for a deleted middle entry (with its chain row) asserts `number_gap` at 2.

### Addendum 5 — the stale status line, shortened (qa-109)

Addendum 3(c)'s stale form cannot meet its own 56-character limit: with 3-digit counts it is 60 characters. It is replaced by:

`<k>/<n> not verified in 8d (oldest <stamp>)` (RED)

With the widest values, `999/999 not verified in 8d (oldest 2026-11-20 18:40Z)` is 53 characters. An entity never verified gives `(oldest never)`. Every other form in 3(c) is unchanged, and qa's 56-character assertion stands.

### Addendum 6 — `journal_chain` keyed by `entry_id` (C-18); the permission-matrix row

**(a) The primary key is `entry_id`; C-18 gets no exemption** (backend-109's question; the lead's pick; seceng agrees and has withdrawn its exemption, `seceng-build-review.md` @ 73203ef3).

§2's `PRIMARY KEY (entity_id, journal_number)` tripped pgTAP 02's `pk_not_uuid` check (C-18). The key changes; the columns do not. §2's `journal_chain` constraints become:
- `journal_chain_pkey PRIMARY KEY (entry_id)`, a uuid that is already NOT NULL and the entry's own id. It replaces `journal_chain_entity_id_journal_number_pk`.
- `journal_chain_entity_number_key UNIQUE (entity_id, journal_number)`, the chain's order, still one link per number per entity.
- `journal_chain_entry_id_key UNIQUE (entry_id)` is dropped, because the primary key covers it.
- The FKs, the CHECKs, `alg_version` and "no default on any column" are unchanged.

The change goes in 0041 (unmerged, so no deployed database carries the old key), `packages/db/src/schema/ledger.ts`, and the 0041 and 0042 snapshots. pgTAP 02's per-reason list stays at five entries, and no `journal_chain` entry is added.

**Ruled texts:**
- §4.2 step 2 (`journal entry <id> is already chained`, 23505) stays as it is. `chain_entry` raises it from its own lookup before the insert, so it names no constraint.
- H9's text list and no other text in this ruling names a `journal_chain` constraint, so nothing else changes.
- A second chain row for one entry, inserted directly without that check, is refused by `journal_chain_pkey` (23505); qa's new case asserts that SQLSTATE and the constraint name. A second row for one `(entity_id, journal_number)` is refused by `journal_chain_entity_number_key` (23505).
- Nothing else names the old key: no ON CONFLICT, no 23505 text; 0042, `verify-v1.sql`, the backfill and `head()` are unchanged.
- ARCH §3.4's purge note ("its key points at the entry") becomes literally true; the ARCH text does not change.

**Unchanged:**
- The encoding, `fields-v1.json`, the golden vectors and `alg_version`: no chain-row column is hashed.
- The verifier (`verify-v1.sql`, `app.verify_chain`): it joins on `(entity_id, journal_number)`, which the unique index serves as the primary key did.
- §5.1's break codes.
- The backfill: it has no ON CONFLICT and names no constraint.

**(b) The `journal-chain-read` row in `packages/tenancy/permission-matrix.json`** (qa-109). It takes the shape of the existing `journal-counter-read` row and matches §2 item 1 and 0042:
- `action`: `Read the journal hash chain`; `tables`: `["public.journal_chain"]`.
- `cells`: viewer `allow`, manager `allow`, owner `allow`, the same as `read-books`, because the chain is readable wherever the entries are.
- `probe`: one `select`, `select entry_id from public.journal_chain where entity_id = :entity`. There is no write probe, because no login role holds a write privilege to probe.
- `note`: `enforced by: SELECT policy journal_chain_select TO poly_app, entity_id = any ((select app.visible_entities())). No login role holds INSERT, UPDATE, DELETE or TRUNCATE; the only writers are app.chain_entry() (poly_journal, at commit) and the purge for a tombstoned entity (poly_purge). poly_verify reads it only inside app.verify_chain(), which poly_worker alone executes (C-24).`

The row asserts only poly_app's read. The non-login roles' policies are pinned by `ledger-chain-grants.test.ts`, not by the matrix.
