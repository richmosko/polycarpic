# POLY-64 architecture ruling (architect)

Inputs:
- **Inventory:** `process/cairn/reviews/POLY-64/arch-inventory.md` @ d9add2e8.
- **Conditions:** `process/cairn/reviews/POLY-64/security-conditions.md` @ 4a262468, made up of:
  - K1–K27;
  - addendum A1, with the items its F2 section keeps (K12, K33, the payload table, the `bytea` grant, the D2 key);
  - "F2: the form that stands is K13, K14 and K34", with K35 and K36;
  - "K20";
  - the exact-texts tables;
  - wrong builds W1–W17.
- **Criteria:** POLY-64.md @ 5930fa06 (C1–C6).

This ruling adopts every condition in force at 4a262468. The one point where it reads a condition differently is D3 in §0. Code claims were read at 4a262468. Claims that no run backs are tagged (unmeasured).

## 0. Findings and departures

- **F1. The marker carries the job's scope** (K12).
  - `app.tx_identity` gains `job_entity_id` and `job_connection_id`, written only by `enter_job`.
  - CHECKs:
    - `(kind ~ '^system:') = (job_entity_id IS NOT NULL)`;
    - `job_connection_id IS NULL` unless the kind is `system:`;
    - `job_connection_id IS NOT NULL` when the kind is `system:import_poll`.
  - Invoker readers `app.job_entity_id()` and `app.job_connection_id()` are built like `current_user_id()` and fail closed to NULL.
- **F2. Nothing outside the import tables under a job marker** (K13, K14, K34–K36).
  - `app.current_user_id()` is **unchanged**: under an `import_poll` marker it returns the linker. There is no `app.job_scope()` and no three-argument `has_role`.
  - **K14:**
    - revoke `poly_worker`'s SELECT on `entity`, `membership`, `notification`, `audit_event` (0003:297) and on the nine `invitation` columns (`tests/db/helpers/grants.ts` :268–276);
    - drop `poly_worker` from those five tables' SELECT policies (0003:259, 268, 276, 282, 287);
    - `entity_type` (0003:291, 300) stays as reference data;
    - before the revoke, the builder greps `apps/worker/src` and `packages/db/src/jobs.ts` for a worker read of the five tables outside a definer, and brings any hit to seceng.
  - **K35:** revoke `poly_worker`'s EXECUTE on `app.visible_entities()` and `app.owner_count(uuid)`. `grants.ts` moves by those two lines (:284, :288).
  - **K36:** `app.has_role(uuid, text)` gains one term. Under a marker whose kind matches `^system:`, it returns false unless `$1 = app.job_entity_id()`. `web` and `signup` are unchanged. This is a `CREATE OR REPLACE` of the 0003 function: same owner, same `SET search_path = ''`, same EXECUTE set.
  - **K34:** a pgTAP pin over `pg_policies`. Every policy whose roles include `poly_worker`, in `public` or `app`, calls `app.job_entity_id()` in its `qual` (and in its `with_check` where one is set). The only exceptions are `entity_type_select` and `tx_identity_own`. qa shows it red on a planted `TO poly_worker USING (entity_id = any(app.visible_entities()))`.
  - **K13's live check:** `app.has_role(entity_id, 'manager')` in every worker policy re-checks the linker on every statement (W13).
  - Measured (seceng): `poly_worker` holds no grant on any ledger or custodial table.
- **D2. `app.job_grant`'s primary key is `connection_id` for this loop** (accepted by seceng).
  - The A1 text `job_grant_pkey` (23505) stands for a second mint.
  - No path revokes or relinks in this loop: K16 gates both, and the revoked-grant tests seed `revoked_at` as the superuser.
  - POLY-194 moves the key to `id`, adds a partial unique index on `(connection_id) WHERE revoked_at IS NULL`, and brings its ruling to seceng.
- **D3. K19's tombstone term has no column to read yet.**
  - `public.user` has no deletion stamp (`packages/db/src/schema/auth.ts`, grep), and the account-deletion route is not built.
  - Ruled: `job_targets` checks now:
    - that the linker holds a manager or owner membership;
    - that the user row exists;
    - that `link_health = 'ok'`.
  - The stamp term and its own case land with POLY-115, which adds the column.
- **K20: `linked_by_user_id` → `user` is ON DELETE NO ACTION** (agreed by seceng).
  - Account deletion tombstones the user row and removes its memberships (ARCH §3.1). The connection stays, `job_targets` resolves no principal (P0002), and the job writes 0 rows.
  - A hard DELETE of a linker's row is refused, loudly.
  - This loop's C-60 test reproduces the tombstone's effect: the memberships are removed and the user row is kept. The test title names POLY-115.

## 1. Database objects

### 1.1 `0037_import_tables.sql` + `packages/db/src/schema/import.ts` (tables, columns, constraints, keys)

- **`provider_connection`**
  - Columns:
    - id; entity_id → entity; created_at;
    - `provider text` (`^[a-z][a-z0-9-]{0,31}$`, `aad.ts`'s provider grammar);
    - `source_type` ∈ ('aggregator','broker_api','file','manual');
    - `linked_by_user_id uuid NOT NULL` → user, NO ACTION;
    - `link_health` ∈ ('ok','token_expired','principal_invalid','stale'), default 'ok';
    - `enc`, `ciphertext`, `key_id`, `alg_version`, nullable.
  - CHECKs: the four credential columns are all NULL or all NOT NULL; `source_type IN ('file','manual')` implies NULL; `provider = 'fake'` implies NULL.
  - Keys: `UNIQUE (entity_id, id)`.
- **`provider_account`**
  - Columns: id, entity_id, connection_id, `provider_account_ref` (1–200), `name` (1–80), `number_mask` (the custodial_account CHECK, nullable), `tracked boolean NOT NULL DEFAULT true`, `custodial_account_id` (nullable).
  - FKs: `(entity_id, connection_id)` → provider_connection, ON DELETE CASCADE; `(entity_id, custodial_account_id)` → custodial_account `(entity_id, id)`.
  - Keys: `UNIQUE (connection_id, provider_account_ref)`; `UNIQUE (entity_id, connection_id, id)`.
- **`import_batch`**
  - Columns: id, entity_id, connection_id, `status` ∈ ('running','done','failed'), started_at, finished_at, range_from, range_to, and `inserted`, `duplicate`, `needs_category` (int NOT NULL DEFAULT 0, CHECK ≥ 0).
  - FK `(entity_id, connection_id)` → provider_connection.
  - Keys: `UNIQUE (entity_id, connection_id, id)`.
- **`raw_transaction`**
  - Columns: id, entity_id, connection_id, batch_id, provider_account_id, `posted_date date`, `amount numeric(20,4)`, `currency` (`^[A-Z]{3}$`), `payee` (≤ 200), `memo` (≤ 500), `provider_txn_id` (nullable, ≤ 200), `dedup_hash bytea NOT NULL` (32 bytes), `status` ∈ ('draft','posted') default 'draft'.
  - FKs: `(entity_id, connection_id, provider_account_id)` → provider_account; `(entity_id, connection_id, batch_id)` → import_batch.
  - Keys: `UNIQUE (entity_id, dedup_hash)` (K26); `UNIQUE (entity_id, id)`.
- **`raw_transaction_payload`** (A1, draft §1.3)
  - Columns: raw_transaction_id PK, entity_id, `payload jsonb NOT NULL` (CHECK `pg_column_size(payload) <= 65536`).
  - FK `(entity_id, raw_transaction_id)` → raw_transaction.
- **`app.job_grant`** (K4, K8, D2)
  - Columns: `connection_id` PK, entity_id, `jobs text[] NOT NULL`, `grant_hash bytea NOT NULL` (CHECK 32 bytes), `enc`, `ciphertext`, `key_id`, `alg_version` (all NOT NULL), created_at, revoked_at.
  - FK `(entity_id, connection_id)` → provider_connection, ON DELETE CASCADE.
  - RLS enabled and forced.
  - No login role holds any privilege on it. Its definers' owner reads and writes it through owner-targeted policies.
- **`app.tx_identity`**: F1's columns and CHECKs.

### 1.2 `0038_import_rules.sql` (FORCE RLS, policies, grants, definers, triggers)

- **`app.job_entity_id()`, `app.job_connection_id()`**: F1.
- **`app.has_role(uuid, text)`**: `CREATE OR REPLACE` with K36's term (F2). `app.current_user_id()` is not changed.
- **K35's revokes** on `visible_entities` and `owner_count` (F2).
- **`app.enter_job(p_job text, p_entity uuid, p_connection uuid, p_grant bytea)`** (K9). The three-argument form is dropped. Owner `poly_authz`, `search_path ''`, RETURNS text, EXECUTE `poly_worker` only. Checks run in this order, with texts from the conditions' exact-texts table:
  1. exact call, `SELECT app.enter_job($1, $2, $3, $4)`;
  2. the job name's shape;
  3. no identity yet, and this is the first write;
  4. `p_grant` is not NULL (22004);
  5. its length is 32 (22023);
  6. if `p_connection IS NULL`, K1's list, which is empty: `job <name> requires a connection`;
  7. K2's list, `{import_poll}`: `job <name> is not allowed`;
  8. the grant (K10: connection, entity, unrevoked, job in `jobs`, `sha256(p_grant) = grant_hash`): `job grant refused`. This runs **before** principal resolution;
  9. `job_targets` resolves exactly one principal (P0002);
  10. the marker is written with its scope.
- **`app.job_targets(text)`**: the real body for `import_poll`, per K19 as D3 reads it.
- **`app.job_schedule(p_job text)`**: K3, exactly the seven named columns in that order. Exact-call text `SELECT * FROM app.job_schedule($1)`.
- **`app.mint_job_grant(p_connection uuid, p_hash bytea, p_enc bytea, p_ciphertext bytea, p_key_id text, p_alg_version int)`**: K33. Owner `poly_authz`, EXECUTE `poly_app` only. `jobs` is set to `{import_poll}` inside the definer. Texts come from A1's table.
- **Web policies (`poly_app`)**, per K15 as A1 amends it:
  - `provider_connection`: SELECT, viewer and up, through column grants that leave out the sealed columns; INSERT under K15's check, including `step_up_fresh()`.
  - `provider_account`: SELECT, viewer and up; INSERT, manager and up; UPDATE of `custodial_account_id` and `tracked`, manager and up.
  - `import_batch` and `raw_transaction`: SELECT, viewer and up (revised K17/K27); INSERT, manager and up.
  - `raw_transaction_payload`: SELECT and INSERT, manager and up.
  - No UPDATE or DELETE on raw_transaction or the payload table.
- **Worker policies (`poly_worker`, K13)**: every one is `TO poly_worker` only. Each has `USING` and `WITH CHECK` of `entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager')`, which re-checks the linker on every statement. The payload table checks the same terms through `EXISTS` on its parent `raw_transaction` row.
  - `provider_connection`: SELECT of its own row, credential columns included.
  - `provider_account`: SELECT and INSERT; UPDATE of `name` only. A1 rules that `tracked` and `custodial_account_id` are never writable by the worker, by column grant.
  - `import_batch`: INSERT, SELECT, and UPDATE of status, finished_at and the counts.
  - `raw_transaction` and `raw_transaction_payload`: INSERT and SELECT.
- **K14's revokes and `TO`-list changes**, as in §0 F2.
- **Audit:**
  - `connection.linked` is written in the link transaction.
  - `provider_account.mapped` is written by an AFTER UPDATE trigger when `custodial_account_id` changes, with payload `{provider_account_id, from, to}`.
  - Neither carries a grant, a hash or a sealed column (K11, K24).
- **raw_transaction triggers:** BEFORE UPDATE OR DELETE raises when OLD.status = 'posted', plus a BEFORE TRUNCATE statement trigger (ARCH §3.3).
- **Matrix:** probes for read-raw-payload (now on `raw_transaction_payload`), upload-csv-ofx and link-connection. `requires` keeps unlink-connection and relink-token inactive (K16).

## 2. `packages/secrets` (K5, K6)

- `Binding.purpose: 'credential' | 'job_grant'` is required.
- `encodeAad` writes format byte `0x02`, then the length-prefixed purpose and the five existing fields.
- `BindingInvalid` gains `'purpose'`.
- No new export, no new dependency, no file read.
## 3. `packages/import`

- `src/adapter.ts`: `ImportAdapter` (ARCH §2.3), `RawTxn` and `ReportedBalance` types.
- `src/fake.ts`: the deterministic `fake` adapter.
  - Accounts come from a fixed list of three, with fixed refs.
  - Rows come from (ref, date), and include one day with two identical rows (ordinal case).
  - It takes an `Opener` and never calls `use`.
- `src/hash.ts`: `dedupHash(...)`, SHA-256 over this encoding (K25):
  - fields: `'v1'`, then `provider_account_id`, then the provider's txn id if present, else `posted_date` (ISO), canonical amount, normalized payee, and the decimal ordinal;
  - each field is a u16 big-endian length followed by UTF-8;
  - normalized payee: NFC, lower case, runs of whitespace collapsed to one space, trimmed;
  - canonical amount: no `+`, no trailing fractional zeros, no trailing `.`, and `-0` → `0`;
  - ordinal: the 0-based index among rows with equal (provider_account, date, amount, normalized payee), in adapter order. It is used only when there is no txn id.
  
  Golden vectors go in `src/hash.test.ts`. Every input is a `raw_transaction` column, which viewers may read. Nothing comes from the payload (A1).
- `src/ingest.ts`: `ingest(tx, credentialOpener, target, range)` inserts the batch, fetches, then inserts with `ON CONFLICT (entity_id, dedup_hash) DO NOTHING RETURNING id`.
  - `inserted` = the rows returned; `duplicate` = the rows read minus `inserted`.
  - The batch is closed `done`.
  - On a throw the transaction rolls back, and a second `withSystem` with the same grant writes a `failed` batch (unmeasured: whether a separate failed-batch write is wanted inside the 60 s budget; qa pins it either way).
- `src/link.ts`: `linkFake(tx, {entityId, actorUserId}, recipient)` runs one transaction:
  - it inserts the connection, the three provider_accounts and the audit event;
  - it generates the grant: 32 bytes from `randomBytes` (K7);
  - it hashes the grant with `node:crypto` and seals it with `purpose: 'job_grant'`;
  - it calls `SELECT app.mint_job_grant($1, $2, $3, $4, $5, $6)` (K33);
  - it zeroes the grant in a `finally`.
  
  `mapAccount(tx, providerAccountId, {custodialAccountId, tracked})` handles mapping. Web calls both; web's allow list already has `import` and `secrets`.

## 4. `packages/db`

- `withSystem(job, target, grant: Uint8Array, fn)` refuses a grant that is not a 32-byte `Uint8Array` with `TypeError('withSystem: a job grant is required')` before any query (K9). The grant goes in as `$4` and is never logged.
- A new confined module, `packages/db/src/schedule.ts`, is exported as `@poly/db/schedule` and importable only by `apps/worker/src/jobs/import-poll.ts`. It reads `job_schedule` with no marker. `jobs.ts` is not widened (seceng's guard table).
- `layers.json` gains three things:
  - the subpath;
  - the confinement entry;
  - the `job_schedule` reserved literal, confined to `schedule.ts`.
  
  *This corrects the inventory, which said layers needed no change.*

## 5. apps/worker

`src/jobs/import-poll.ts` is a `Job` named `import_poll`, with `everyMs` 3 600 000. That interval is ruled for the fake; POLY-194 owns the schedule. Each run:

1. Read the targets from the schedule.
2. For each target, build two openers (K6), one with `purpose: 'job_grant'` and one with `purpose: 'credential'`.
3. Call `grantOpener.use(sealedGrant, g => withSystem('import_poll', target, g, tx => ingest(tx, credentialOpener, target, last30Days)))`.
4. Log only the job, entity_id, connection_id, the error's name and its SQLSTATE (K11).

One target's failure does not stop the others. The job is registered in `src/jobs/index.ts`.

## 6. apps/web (K21–K23)

- `POST /api/v1/entities/[id]/connections`
  - Body: `{ provider: 'fake' }`, strict; any other key or value gets 400 `{code:'invalid'}`.
  - Manager and up, with step-up (403 `step_up_required`) and `limit('link', …)`.
  - Answers 201 with `{ connection: {id, provider, sourceType, linkHealth}, accounts: [{id, name, numberMask, tracked, custodialAccountId}] }`.
- `PATCH /api/v1/entities/[id]/provider-accounts/[pa]`
  - Body: `{ custodialAccountId: uuid | null, tracked?: boolean }`, strict.
  - Manager and up, no step-up, `limit('map', …)`.
  - Answers 200 with the account in the shape above.
- `LimitedAction` gains `'link' | 'map'`.
- Both routes go in `src/lib/api/registry.ts`, and the OpenAPI spec is regenerated.

## 7. Who builds what

| Who | Paths |
|---|---|
| qa-engineer (POLY-64c) | **New:** `tests/db/import-tables.test.ts`, `tests/db/import-grants.test.ts`, `tests/db/import-policies.test.ts`, `tests/db/import-enter-job.test.ts`, `tests/db/import-poll.test.ts`, `tests/db/import-link.test.ts`, `tests/db/pgtap/14_import.sql`, `packages/import/src/{hash,fake,ingest,link}.test.ts`, `apps/worker/src/jobs/import-poll.test.ts`, `apps/web/src/routes/api/v1/entities/[id]/connections/server.test.ts`, `apps/web/src/routes/api/v1/entities/[id]/provider-accounts/[pa]/server.test.ts`, `tests/layers/fixtures/38-db-schedule/*`. **Edited:** `packages/secrets/src/{aad,opener,seal}.test.ts`, `packages/secrets/tests/support.ts`, `packages/secrets/tests/types/surface.ts`, `apps/web/src/lib/server/rate-limit.test.ts` (only if it pins the action list), `packages/tenancy/permission-matrix.json`, `infra/ci/changes.mjs`, `tests/ci/db-areas.test.ts`, `tests/ci/db-filter-imports.test.ts`, and seceng's **moves** rows: `tests/db/pgtap/07_identity_marker.sql`, `tests/db/pgtap/01_roles.sql`, `tests/db/helpers/grants.ts`, `tests/db/helpers/marker.ts`, `tests/db/identity-marker.test.ts`, `tests/db/wrappers.test.ts`, `packages/db/src/marked-of.test.ts`, `packages/db/src/rollback-failure.test.ts` |
| backend-lead (POLY-64d) | `packages/db/migrations/0037_import_tables.sql`, `packages/db/migrations/0038_import_rules.sql`, `packages/db/migrations/meta/{_journal.json,0037_snapshot.json,0038_snapshot.json}`, `packages/db/src/schema/import.ts`, `packages/db/src/context.ts`, `packages/db/src/schedule.ts`, `packages/db/package.json`, `packages/db/sql/definers.json`, `packages/secrets/src/{types,aad,errors}.ts`, `packages/import/src/{adapter,fake,hash,ingest,link,index}.ts`, `apps/worker/src/jobs/{import-poll,index}.ts`, `apps/web/src/routes/api/v1/entities/[id]/connections/+server.ts`, `apps/web/src/routes/api/v1/entities/[id]/provider-accounts/[pa]/+server.ts`, `apps/web/src/lib/server/rate-limit.ts`, `apps/web/src/lib/api/registry.ts`, `apps/web/openapi/openapi.json`, `layers.json` |
| seceng (POLY-64a) | `docs/SECURITY/**`: §4.4, C-60, §11's reach, §4.2.1 |
| architect (POLY-64b) | `docs/ARCH/**` after green: §2.3 (the hash encoding, the fake), §3.1 (the import tables, `app.job_grant`), §3.3 (marker scope, the four-argument `enter_job`, `job_schedule`, the K14 and K35 revokes, K36 on `has_role`, and the K34 pin), §6.3 (purpose in the AAD) |

Every path above falls within its sub-issue's `paths` field (POLY-64c and POLY-64d @ 5930fa06). `infra/ci/changes.mjs` is in 64c only, and `layers.json` is in 64d only.

Not touched: Compose, `build.yml`, `infra/backup` (the drill triggers come in POLY-191), `tests/config`, `eslint.config.js`.

## 8. For qa

### 8.1 Assertions that would pass a wrong build

Seceng's W1–W17 all hold. These are added:

1. "A re-run inserts no row" passes if the first run inserted none. Assert that the first run inserted more than 0, that the second inserted 0, and that the second's duplicate count equals the first run's count.
2. Partial overlap: pre-insert a subset. The duplicate count must equal the subset's size, not the fake's length. This catches a count taken from the input rather than from `RETURNING`.
3. Ordinal: two identical rows on one day store 2, and a re-run stores 0. A hash that drops the ordinal would store 1.
4. "The fake opens nothing": a spy `Opener` whose `use` throws. The poll still completes, and the spy records 0 calls.
5. "No grant reads 0 rows" passes on an empty table. Seed raw rows first, with the positive control that a granted job reads them.
6. Posted freeze: a `posted` row (set by the table owner in the test) refuses UPDATE through the trigger's raise. A draft row's UPDATE as `poly_worker` is refused by privilege (42501, `permission denied for table raw_transaction`). These are two separate assertions.
7. Mapping across entities: mapping to another entity's custodial account is refused by the composite FK (23503), beside a same-entity positive case.
8. A `connection.linked` audit row exists after a link, and none after a refused link (rollback).
9. K20: tombstoning per §3.4a is not built (POLY-115). The test removes the linker's membership, then asserts the job writes 0 rows, and that `DELETE FROM "user"` for the linker is refused by the FK. That pins NO ACTION.
10. K34 is shown red on the planted `visible_entities` policy, and green once that plant is dropped. A pin that only counts policies passes a wrong `qual`, so assert that the `qual` and `with_check` text calls `app.job_entity_id()`.
11. Payload split: a viewer reads the `raw_transaction` row and its `dedup_hash`, and gets 0 rows from `raw_transaction_payload`. The manager gets both (positive control). A build that leaves the payload in `raw_transaction` with a viewer-readable row fails this.
12. K14, K35 and K36 are separate guards, and each gets an isolating case.
    - **K14:** `has_table_privilege('poly_worker', t, 'SELECT')` is false for each of the five tables. Each SELECT under the marker gives 42501 `permission denied for table <table>`. The positive control is the same SELECT through `withSession` as the linker, which returns rows.
    - **K35:** `has_function_privilege('poly_worker', …, 'EXECUTE')` is false for `visible_entities()` and `owner_count(uuid)`.
    - **K36:** the linker owns entities A and B. Under an `import_poll` marker for A, `has_role(B,'viewer')` is false, and `has_role(A,'manager')` is true (positive twin). Under a `web` marker for the same linker, `has_role(B,'viewer')` is true, which shows that K36 touches only system kinds.
    - Under the marker, `current_user_id()` still returns the linker (F2: unchanged).
13. The matrix row read-raw-payload names `public.raw_transaction_payload`. Its probe hits that table, not `raw_transaction`.

### 8.2 Existing tests this build changes

Seceng's guard table (in security-conditions.md), rows marked **moves**, plus the `layers.json` fixture additions in §4. All of these go to the lead before the red run. Added by K14: any existing `tests/db` file that reads one of the five tables as `poly_worker` moves to a 42501 expectation. qa lists them before the red run (unmeasured).

## Addendum 1 (range nullability; RC10's sealing key)

1. **`import_batch.range_from` and `range_to` are `date NOT NULL`.** This confirms what qa's slice asserts and the builder took.
   - Every batch is a fetch over a stated range: the poll's last 30 days (§5).
   - A file import (POLY-77) records the span it was asked for, so even an empty file has one.
   - A NULL range would leave the import status of ARCH §2.4 unable to say what a batch covered.
2. **RC10 is adopted whole** (security-review.md @ 465a42b1). It does not conflict with ARCH: §2.2 and TB-4 hold that web seals with public keys only and the worker alone holds the keyring, and RC10 keeps that split.
   - **§6 gains:** the link route reads its `Recipient` from `apps/web/src/lib/server/recipient.ts`. That module parses `CREDENTIAL_PUBLIC_KEY_FILE` once at start, through `@poly/config`, and reads no file itself.
   - The route answers 503 `{code:'link_unavailable'}` when the recipient is unset or invalid, or when `seal()` refuses it. This comes after authentication, the role check, step-up and the rate limit, and before any write.
   - **§7, POLY-64d gains:** `apps/web/src/lib/server/recipient.ts` and `packages/config/src/registry.ts` (one row, RC10a).
   - **§7, POLY-64c gains** RC10c's tests (unset, malformed and all-zero key → 503, each with zero rows; a valid key → 201 and the grant opens), in the link route's test file, and a unit test `apps/web/src/lib/server/recipient.test.ts`.
   - Compose is not touched. Box wiring goes to POLY-165, and RC10e's risk decision goes to POLY-77.
   - **ARCH, after green:** §3.1 records the variable alongside web's secret-file list.
3. **RC11 is adopted (security-review.md @ 6785e097): `entity_type` is a tenant table, not reference data.**
   - `entity_type_select` (0003:291–292) reads `public.entity` in a subquery, and shows the linker's own custom types through `owner_user_id = current_user_id()`.
   - This replaces §0 F2's "`entity_type` stays as reference data". In its place:
     - revoke `poly_worker`'s SELECT on `entity_type`'s five columns (0003:300; `grants.ts` :263–267);
     - drop `poly_worker` from `entity_type_select`'s `TO` list.
   - K34's exception list (§0 F2) becomes **`tx_identity_own` alone**.
   - §8.1 item 12's K14 case covers six tables, `entity_type` included, with 42501 `permission denied for table entity_type`.
   - The existing tests that move are RC11's: `04_tenancy.sql` :84–85, `tenancy.test.ts` :426–431, `07_identity_marker.sql` :112–114 and :117–119.
4. **RC12 and RC13 are adopted** (security-review.md @ 74eff8b7). Neither conflicts with ARCH: §2.2's API posture checks the body first (400 `invalid`) and then step-up (403 `step_up_required`), and §2.4's custodial-accounts command already answers 404 `not_found` to a viewer, a non-member and an unknown entity. The rate limit's place between those two is new and is RC12's.
   - **§6, the answers:** RC12's table replaces any 403 `forbidden` in §6; no API route answers it.
     - Link route order: 400 `invalid`, then 429 `too_many`, then 403 `step_up_required`, then 404 `not_found` (viewer, non-member, unknown entity, non-uuid id), then 503 `link_unavailable`.
     - Map route order: 400, then 429, then 404. The 404 covers a viewer, a non-member, an unknown or foreign provider_account, and a foreign or unknown `custodialAccountId` (23503 maps to 404).
     - No 4xx or 5xx response writes a row.
   - **§1.2, K15 corrected:** `provider_connection`'s INSERT `WITH CHECK` uses `app.recent_auth_ok()`, not `app.step_up_fresh()`, which `poly_app` cannot run (0014:148–153). `linkFake` calls `SELECT app.recent_auth_ok()` first, in the same transaction, for the early 403.
   - **§1.2, K33 corrected:** `mint_job_grant` requires the marker kind `'session'` (that is `withSession`'s kind, not `'web'`) and checks `app.step_up_fresh()`. 0038 grants `EXECUTE ON FUNCTION app.step_up_fresh() TO poly_authz`, and `grants.ts` gains that one line.
   - **§0 F1:** the CHECK keeps the existing kinds, `kind IN ('web','signup','auth','session') OR kind ~ '^system:[a-z][a-z0-9_]{0,62}$'`, with K12's terms added.
   - **§8.1:** every "web marker" means a `withSession` marker, of kind `'session'`. W18 is added: the fresh-step-up link inserts its row, and the stale one is refused.
5. **One payload row per raw row.** `ingest` inserts exactly one `raw_transaction_payload` row for each `raw_transaction` row that its `ON CONFLICT … DO NOTHING RETURNING id` returns, in the same transaction.
   - A skipped duplicate gets no payload row, and the stored payload is never replaced.
   - The payload table's primary key on `raw_transaction_id` makes it at most one. Writing it for every inserted row makes it exactly one.
   - A payload that does not fit (its CHECK) fails the whole run, which leaves no raw row without a payload.
6. **RC10's reader, and the test harness: option (a).**
   - `recipient.ts` keeps `loadConfig('web', process.env)` on first use, cached in the module, with any throw mapped to `invalid`.
   - The db harness (`tests/db/helpers/web-api.ts`) sets a complete, valid web environment before it loads web: every variable `loadConfig('web')` requires, with `DATABASE_*` taken from the test server and `APP_ENV=development`. `packages/config/src/loader.test.ts`'s `good('web')` is the model. Each case varies only `CREDENTIAL_PUBLIC_KEY_FILE`.
   - The harness asserts once, before any route call, that `loadConfig('web', process.env)` does not throw. A broken harness then fails as a harness fault, not as nine 503s.
   - **Why not (b),** a reader that reads only this one variable:
     - it would read the file in web (RC10b forbids that);
     - it would copy `check.ts`'s final-newline strip and whitespace and multiline faults (:235–239) into a second home;
     - it would skip the per-service check.
   - In staging and production, `main.ts` runs the same `loadConfig('web')` at start and refuses to start on any fault, including the plain-stem refusal. So the reader sees exactly the configuration that start validated.
   - `providers.server.ts` has no db-harness test to follow, so (a) sets the precedent.
7. **The link and map routes' 404s narrow: a server-side refusal is a logged 500, never `not_found`** (agreed with seceng, security-review.md @ 286d8f71, "addendum 1, item 7").
   - **Measured (e4bbfe4b):** both routes map every 42501 and 23503 to 404, and log nothing on that path. A 42501 raised inside `mint_job_grant`, or a drifted grant, therefore reads as "not found".
   - **Link, where the check lives:** `packages/import/src/link.ts`, not the route.
     - `linkFake` runs the `provider_connection` INSERT on its own, and catches errors **from that statement only**.
     - It throws a named `LinkRefused` only for:
       - (a) 42501 whose message is exactly `new row violates row-level security policy for table "provider_connection"`;
       - (b) 23503 whose `constraint` is exactly `provider_connection_entity_id_entity_id_fk`.
     - Every other error, and every error from a later statement (`provider_account`, `mint_job_grant`, the 23505 on a second mint), propagates unchanged.
     - The route maps `LinkRefused` to 404 `{code:'not_found'}` and no longer reads SQLSTATEs. Anything it does not map is rethrown, and `hooks.server.ts` `handleError` answers 500.
     - The statement scope keeps a definer-side 42501 from ever becoming a 404, whatever its message. The exact text keeps `permission denied for table provider_connection` (a column-grant drift) from becoming one.
     - Postgres names no table on an RLS error, so the message is the only table signal, and it is used together with the statement. A translated `lc_messages` turns refusals into 500s, which is loud, and the viewer twin catches it.
   - **Map, the same rule:** 404 only for:
     - `ProviderAccountNotFound` (0 rows updated under RLS: a viewer, a non-member, or an unknown or foreign provider_account);
     - `MappingTargetNotFound`, which `mapAccount` throws for a 23503 from its own UPDATE whose `constraint` is exactly `provider_account_custodial_fk` (a foreign or missing custodial account).
     
     Any 42501, any other error and a failure in the audit trigger go to the logged 500.
   - **What `web.error` carries:** `@poly/config/log` reduces `err` to `{type, code}` (log.ts:57–66, C-33). The line is exactly `{event:'web.error', outcome:'error', err:{type, code}, status:500, route}`, and the body is `{message:'Internal Error'}`. A pg error's message, `detail`, `where` and stack never reach the log.
   - **Where the code comes from (option (c), in `errOf`).** Drizzle wraps the pg error, so the top-level `code` is undefined. Measured on backend-64 caadf673, the line then carries `{type:'Error'}` only.
     - The worker's K11 fields have the same gap: `import-poll.ts` `errFields` reads `e.code`, so `sqlstate` is `null`.
     - **Rule, in `packages/config/src/log.ts` `errOf`** (with seceng's three tightenings, security-review.md @ 3dd4959d):
       - The walk runs only when `v` is an `Error` whose own `code` is `undefined`. An own code that is present but fails the schema is dropped, never replaced by a cause's.
       - It follows `.cause` at most 3 levels, and only while each cause is `instanceof Error`.
       - It takes the first cause whose `code` is a string matching `^[0-9A-Z]{5}$`, a SQLSTATE.
     - Only `cause` and `code` are read, inside one `try`: not the message, `detail`, `constraint` or `type`. A non-SQLSTATE code (`ECONNREFUSED`) is not lifted. A getter that throws gives `{type}` alone, never a throw.
     - An Error's own valid `code` keeps precedence, so `log.test.ts:150` stays green.
     - **Why one home:** (a) fixes web alone and leaves the worker's K11 gap. (b) fixes two call sites and leaves every other wrapped error. (d) drops the operator signal: a drifted grant should read as 42501 in the log.
     - The blast radius: every service's `err` may gain a five-character code it already had one level down. That code is under the schema's existing `code` pattern, and it carries no data.
     - **Required:** `import-poll.ts` logs `err: e` in place of its hand-built `errFields`. The closed log schema has always dropped `error_name` and `sqlstate` (seceng, 3dd4959d), so K11's name and SQLSTATE reach the log only as `err:{type, code}`.
   - **Tests (qa):**
     - `packages/config/src/log.test.ts`:
       - an `Error` with no `code`, whose `cause` has `code:'42501'` and a canary message, gives `{type:'Error', code:'42501'}` with no canary;
       - a cause code `ECONNREFUSED`, and a SQLSTATE 4 levels down, are not lifted;
       - a throwing `cause` getter gives `{type:'Error'}`;
       - a plain-object cause `{code:'42501'}` (not an `Error`) is not lifted;
       - an own code that fails the schema, with a cause carrying `42501`, gives `{type:'Error'}`.
     - The item 7 fault tests assert `err` equals `{type:'Error', code:'42501'}`, not merely that it has the right keys.
     - The worker test asserts `err.code` on a refused `enter_job`.
   - **§7:** 64d adds `packages/config/src/log.ts` and `apps/worker/src/jobs/import-poll.ts`, both already within 64d's paths. 64c adds `packages/config/src/log.test.ts`.
   - **Tests (qa):**
     - **Link fault** (`tests/db/import-link-post.test.ts`):
       - as the superuser, `REVOKE INSERT ON app.job_grant FROM poly_authz`, and assert `has_table_privilege` is false (the fault fired);
       - a manager with fresh step-up and a valid key gets 500, zero rows in `provider_connection`, `provider_account` and `app.job_grant`, and one `web.error` line for the link route whose keys are exactly those above, containing neither the grant's bytes nor its hash (recovered as in W17, with a planted positive control);
       - re-grant in a `finally`.
       
       Twins: a viewer and an unknown entity still get 404 and no `web.error` line.
     - **Map fault** (the map-route test file):
       - as the superuser, `REVOKE UPDATE (tracked) ON public.provider_account FROM poly_app`, and assert `has_column_privilege` is false;
       - a manager's PATCH with `tracked` gets 500 and one `web.error` line, and `custodial_account_id` is unchanged;
       - re-grant in a `finally`.
       
       Twins: a viewer and another entity's custodial account each get 404, with no `web.error` line.
   - **§7 adds** `packages/import/src/link.ts` (`LinkRefused`, `MappingTargetNotFound`) to 64d's existing paths. No new file.
