---
kind: ruling
issue: POLY-194
sub-issue: POLY-194a
author: architect
base: 7da6284d
---
# POLY-194 ruling (architect): link from the UI, unlink through a worker job

This is the whole ruling, re-issued. It replaces e4b0cf99 and its addenda A1 and A2. It folds in:
- seceng's conditions @ 7cd4732c (`security-conditions.md`, reconciled to this ruling's names);
- the lead's picks;
- ux-194's design @ 7da6284d (`docs/DESIGN/styled-screens/connections.html`).

Names and refusal texts are this ruling's.

Scope after the cut (POLY-194 @ e41f815f): criteria 1, 2, 5 and 6, the staging check, and the carried items. Sync now and the schedule are POLY-204's. Showing a failed revoke, and backing off between retries, are POLY-77's (N23a). Revoking on account deletion and on purge is POLY-115's; this loop's job and `finish_unlink` are the seam it calls.

Claims are read from the tree; nothing was run. A claim no run backs is tagged (unmeasured).

## 0. Decisions in force

| # | Decision | Form |
|---|---|---|
| D1 | Unlink keeps every imported row | A tombstone in place: `provider_connection.state` moves one way, `linked` → `unlinking` → `unlinked`. The sealed columns are cleared and the `job_grant` row is deleted. No row of `provider_account`, `import_batch`, `raw_transaction`, the payload, `draft` or `rule` is touched, and no FK changes. Mapping stays editable on an unlinked connection's accounts (N28) |
| D1 order | Grant first, then the provider revoke by a worker job, then the end state | `app.unlink_connection` narrows the grant's `jobs` to `{connection_revoke}` in the request transaction, so no poll can enter after that commit (N17). A poll that entered before the commit may finish after it, and its rows are kept (N18). The worker's `connection_revoke` job enters through `enter_job` on that grant and revokes at the provider. `app.finish_unlink()` then clears the credential, deletes the grant and sets `unlinked`, all in that one transaction |
| D2 | `created_xid` | §1.1. The mint also checks `created_at = now()` and `state = 'linked'` (N13). Restores are `pg_restore` of a logical dump, so a restored xid can recur |
| D3 | Matrix | `unlink-connection` goes active under exactly `app.unlink_connection`. `relink-token` stays inactive: relink is not in these criteria, and token refresh is POLY-193's |
| D4 | `job_grant` key | The key stays `connection_id`. Revoked rows are not kept: `finish_unlink` deletes the row. A link always inserts a new connection and a tombstone is never re-linked, so a new grant never sits beside a revoked one. `revoked_at` stays, unused |
| D6 | Persona linking | §3 |
| N11 | Fake links in production | Refused at the link route, and filtered out of the provider list, both from the one registry (§3, §4) |
| channel | Request channel shaped for POLY-204 | `app.connection_request`, with `kind` CHECK `('revoke','sync')`. Only `revoke` has a writer in this loop |

## 1. Database: 0045 (drizzle, generated) and 0046 (custom)

The split follows 0037/0038. Both run as `poly_migrator` under `SET ROLE poly_owner`.

### 1.1 Tables, columns, CHECKs and the state trigger

**`provider_connection` (0045):**
- New columns:
  - `state text NOT NULL DEFAULT 'linked'`;
  - `unlinked_at timestamptz`.
- New CHECKs:
  - `provider_connection_state_check`: `state IN ('linked','unlinking','unlinked')`;
  - `provider_connection_unlinked_check`: `(state = 'unlinked') = (unlinked_at IS NOT NULL) AND (state <> 'unlinked' OR enc IS NULL)`.
- `provider_connection_no_credential_check` is replaced by: `(source_type NOT IN ('file','manual') AND provider <> 'fake' AND provider NOT LIKE 'fake-%') OR enc IS NULL` (N9).

**`app.connection_request` (0045):**
- Columns:
  - `id uuid PK DEFAULT gen_random_uuid()`;
  - `entity_id uuid NOT NULL`;
  - `connection_id uuid NOT NULL`;
  - `kind text NOT NULL`;
  - `requested_by_user_id uuid NOT NULL`;
  - `requested_at timestamptz NOT NULL DEFAULT now()`;
  - `done_at timestamptz`.
- CHECK `connection_request_kind_check`: `kind IN ('revoke','sync')`.
- FKs:
  - `connection_request_connection_fk`: `(entity_id, connection_id)` → `provider_connection (entity_id, id)`, NO ACTION;
  - `connection_request_requested_by_fkey` → `user(id)`, NO ACTION.
- Unique partial index `connection_request_open_key` on `(connection_id, kind) WHERE done_at IS NULL`.

**Hand-written in 0046, kept out of the drizzle schema:**
- `ALTER TABLE public.provider_connection ADD COLUMN created_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id();`. The column is in no role's INSERT or UPDATE grant.
- On `app.connection_request`: ENABLE and FORCE ROW LEVEL SECURITY; `REVOKE ALL … FROM PUBLIC`; trigger `connection_request_91_no_truncate` (`app.refuse_truncate()`, ENABLE ALWAYS).
- `tx_identity_connection_revoke_check`: `kind <> 'system:connection_revoke' OR job_connection_id IS NOT NULL`.
- The one-way state guard (N25):
  - function `app.check_connection_state()`, invoker, owner `poly_owner`;
  - trigger `provider_connection_40_state`: BEFORE UPDATE OF `state` ON `provider_connection`, FOR EACH ROW, ENABLE ALWAYS;
  - it allows `linked→unlinking`, `unlinking→unlinked`, and an unchanged state;
  - anything else raises 42501 `connection state change refused`.

### 1.2 Grants and policies (0046)

- **`poly_authz` on `provider_connection`:**
  - `REVOKE SELECT … FROM poly_authz`;
  - `GRANT SELECT (id, entity_id, created_at, provider, source_type, linked_by_user_id, link_health, state, unlinked_at, created_xid)`. That is every column except `enc`, `ciphertext`, `key_id` and `alg_version` (N14);
  - `GRANT UPDATE (state, unlinked_at, enc, ciphertext, key_id, alg_version)`;
  - policy `provider_connection_authz_update`: FOR UPDATE TO `poly_authz`, USING and WITH CHECK `true`.
  - No role gets DELETE.
- **`poly_authz` on `app.job_grant`:**
  - `GRANT UPDATE (jobs), DELETE`;
  - policies `job_grant_authz_update` and `job_grant_authz_delete`, each `true`.
- **`poly_authz` on `app.connection_request`:**
  - `GRANT SELECT, INSERT, UPDATE (requested_by_user_id, requested_at, done_at)`;
  - one policy for each of SELECT, INSERT and UPDATE, `TO poly_authz`, each `true`.
  - No login role holds any privilege on the table.
- **`poly_govern`:**
  - `GRANT SELECT (id, entity_id, provider) ON public.provider_connection`;
  - policy `provider_connection_govern_read`: FOR SELECT TO `poly_govern` USING `true`.
  - The audit triggers in §1.4 need it.
- **`poly_app`:**
  - `GRANT SELECT (state, unlinked_at) ON public.provider_connection`;
  - the INSERT grant is unchanged;
  - no UPDATE and no DELETE (N4).
- **`poly_worker`:** unchanged. It reads the sealed columns under the job marker through its existing SELECT policy.

### 1.3 Definers (0046)

Each definer here is owned by `poly_authz` and sets `search_path = ''`.

**`app.mint_job_grant`, replaced.** 0038's body, with one change: the lookup becomes `WHERE c.id = p_connection AND c.created_xid = pg_catalog.pg_current_xact_id() AND c.created_at = pg_catalog.now() AND c.state = 'linked'` (N13). The refusal stays 42501 `job grant mint refused`.

**`app.job_targets(text)`, replaced.** It returns the same columns, as a UNION of two branches:
- **`import_poll`:** 0043's body plus `AND c.state = 'linked'`.
- **`connection_revoke`:**
  - Returns `(c.entity_id, r.requested_by_user_id, c.id)`.
  - Joins `app.connection_request r` on `r.connection_id = c.id AND r.entity_id = c.entity_id AND r.kind = 'revoke' AND r.done_at IS NULL`.
  - Keeps a row only when `c.state = 'unlinking'`, the requester's user row exists, the requester holds a `manager` or `owner` membership on the entity, and `NOT app.seat_locked(c.entity_id, r.requested_by_user_id)`.
  - The principal is the user who asked for the unlink, never the linker (N20).

**`app.enter_job`, replaced.** 0038's body, with K2 as `p_job NOT IN ('import_poll', 'connection_revoke')`. It takes no row lock.

**`app.job_schedule(text)`, replaced.** 0038's body, with `p_job IN ('import_poll', 'connection_revoke')`. It keeps its seven columns.

**`app.unlink_connection(p_entity uuid, p_connection uuid) RETURNS void`.** VOLATILE; EXECUTE `poly_app` only. It has no exact-call guard: it is a user action that the matrix probe composes, as with `begin_export`. Checks run in this order:

| Step | Check | Refusal |
|---|---|---|
| 1 | `app.current_user_id()` is NULL, or the marker's kind is not `session` | 42501 `no user in context` |
| 2 | `NOT app.step_up_fresh()` (nothing of the target has been read yet) | 42501 `step_up_required` |
| 3 | No row `WHERE id = p_connection AND entity_id = p_entity`, taken `FOR UPDATE` | P0001 `not_found` |
| 4 | `app.seat_locked(p_entity, caller)` | P0001 `not_found` |
| 5 | `NOT (app.has_role(p_entity,'owner') OR (app.has_role(p_entity,'manager') AND linked_by_user_id = caller))` | P0001 `not_found` |
| 6 | `state = 'unlinked'` | P0001 `not_found` |

Then it makes three writes, in this order:
- (a) `UPDATE app.job_grant SET jobs = ARRAY['connection_revoke']` for the connection. If no row matches: XX000 `job grant missing`. This cannot happen, because the grant is minted in the link transaction.
- (b) `UPDATE … SET state = 'unlinking' WHERE … AND state = 'linked'`.
- (c) Upsert the open `revoke` request: `INSERT … ON CONFLICT (connection_id, kind) WHERE done_at IS NULL DO UPDATE SET requested_by_user_id = EXCLUDED.requested_by_user_id, requested_at = now()`.

A re-request on an `unlinking` connection re-stamps the requester. An owner can use this to restart a revoke whose earlier requester lost standing (N20, N24).

**`app.finish_unlink() RETURNS void`.** EXECUTE `poly_worker` only.

| Step | Check | Refusal |
|---|---|---|
| 1 | The call text is not `SELECT app.finish_unlink()` | 42501 `an identity definer must be called on its own` |
| 2 | The marker's kind is not `system:connection_revoke` | 42501 `finish_unlink needs a connection_revoke job` |
| 3 | The marker's connection (`job_connection_id()`, `job_entity_id()`), taken `FOR UPDATE`, is not `unlinking` | 42501 `connection is not unlinking` |

Then it:
- sets `state = 'unlinked'`, `unlinked_at = now()`, and the four sealed columns to NULL;
- deletes the `job_grant` row;
- sets `done_at = now()` on the open `revoke` request.

### 1.4 Audit (0046)

Both trigger functions are owned by `poly_govern`, take the actor as 0038 does, and are ENABLE ALWAYS. No payload carries a sealed column, a grant, a hash, a key id or provider text.

| Trigger → function | Fires | Writes |
|---|---|---|
| `provider_connection_51_audit_state` → `app.audit_connection_state()` | AFTER UPDATE OF `state` ON `provider_connection`, FOR EACH ROW, WHEN `OLD.state IS DISTINCT FROM NEW.state` | `NEW.state = 'unlinking'`: `connection.unlink_requested` `{connection_id, provider}`. `NEW.state = 'unlinked'`: `connection.unlinked` `{connection_id, provider}` |
| `connection_request_50_audit` → `app.audit_connection_request()` | AFTER UPDATE OF `requested_by_user_id` ON `app.connection_request`, FOR EACH ROW, WHEN `NEW.kind = 'revoke'` | `connection.unlink_requested` `{connection_id, provider, repeat: true}` (N20) |

## 2. Worker and `packages/import`

**`packages/db/src/schedule.ts`:** `readSchedule(job: 'import_poll' | 'connection_revoke')`, with the job passed as `$1`. In `layers.json`, `confined` becomes `["apps/worker/src/jobs/import-poll.ts", "apps/worker/src/jobs/connection-revoke.ts"]`.

**`packages/import/src/unlink.ts`:**
- `unlinkConnection(tx, entityId, connectionId)` maps 42501 `step_up_required` to `StepUpRequired`, and P0001 `not_found` to `ConnectionNotFound`. Anything else propagates.
- `revokeConnection(tx, credentialOpener, target)`:
  - reads the marker connection's `provider, enc, ciphertext, key_id, alg_version` (0 rows throws);
  - calls `adapterFor(provider, credentialOpener).revoke(sealed | null)`;
  - then runs `SELECT app.finish_unlink()`.
- Reserved literals: `unlink_connection` and `finish_unlink` map to `packages/import/src/unlink.ts`. Each gets one pass and one fail fixture under `tests/layers/fixtures/36-reserved-literal/`.

**The adapter contract** on `ImportAdapter.revoke` (`adapter.ts`): idempotent, so revoking an already-revoked or unknown token succeeds (N22).

**`apps/worker/src/jobs/connection-revoke.ts`**, built like `pollOne`:
- The grant opener stays in the module, and `withSystem('connection_revoke', …, revokeConnection)` runs inside `grantOpener.use`.
- A failing target:
  - logs `connection_revoke.target` at error with `entity_id`, `connection_id` and `err`, through the declared-field filter;
  - stays `unlinking`, with its sealed columns and grant kept;
  - is retried on the next tick (N23).
- It returns `{ targets, revoked, failed }`.
- In `jobs/index.ts`: `{ name: 'connection_revoke', everyMs: 60_000 }`.

## 3. The adapter registry and persona linking

**`packages/import/src/adapters.ts` is the one registry.** It exports:
- `LINKABLE_PROVIDERS: readonly { id, name, description, group }[]`:
  - built from `fake` plus every `PERSONAS` key, never typed out;
  - `group` is `'bank' | 'file' | 'test'`, and every fake-family entry is `'test'`;
  - the texts are below. The persona's text sits in the registry; `PersonaProfile` is unchanged.

  | id | name | description |
  |---|---|---|
  | `fake` | Fake source | Three accounts and a fixed set of sample transactions. No bank is contacted. |
  | `fake-persona-1` | Persona 1 | A household's month of everyday activity: checking, savings, a credit card and brokerage cash. No bank is contacted. |

- `isFakeProvider(id)`: `id === 'fake' || id.startsWith('fake-')`.
- `linkableProviders(appEnv)`: `LINKABLE_PROVIDERS`, with every fake-family id removed when `appEnv === 'production'` (N11).
- `discoveredAccounts(id)` and `isLinkableProvider(id)`.

**Registry pins (N10).** A unit test pins:
- every `PERSONAS` key to `^fake-`;
- each key to its profile's `id`;
- every fake-family entry to group `test`.

`adapterFor` in `ingest.ts` reads the same registry. A comment there states that `fake` and `fake-*` resolve only to in-process adapters, and that an unregistered `fake-*` throws.

**`linkFake(tx, scope, recipient, provider)`:**
- `provider` is required, typed as the registry's id union: `'fake' | keyof typeof PERSONAS`, with `PERSONAS` typed by literal key.
- The connection insert, `discoveredAccounts(provider)` and the seal binding all carry it (N8).
- `seam.ts` is updated.

**`linkBody`:** `z.strictObject({ provider: z.enum(LINKABLE_PROVIDERS.map((p) => p.id)) })`.

## 4. Web API

### `POST …/connections` (link)

Manager or above, with step-up (N1). The route checks in this order:
1. The body: 400 `invalid`.
2. The production refusal (N11). When `loadConfig('web').APP_ENV === 'production'` (read as `recipient.ts` reads its config) and `isFakeProvider(body.provider)`, answer 400 `invalid`, with the same body as an unknown id. This comes before the limit is counted, and nothing is written.
3. The limit: 429.
4. The step-up: 403.
5. The database: 404.
6. The key: 503.

Success is 201, unchanged.

### `GET …/connections` (new handler)

Viewer or above. It answers 200 `{ canLink, canMap, providers, connections }`:
- `providers` = `linkableProviders(APP_ENV)`;
- `canMap` = `has_role(id,'manager')`;
- `canLink` = `has_role(id,'manager')`. The page hides New connection when `providers` is empty.

Each connection has exactly these keys: `{ id, provider, providerName, sourceType, linkHealth, state, linkedAt, unlinkedAt, linkedByMe, canUnlink, accounts, running, lastBatch, forReview }`.
- `linkedByMe` is `linked_by_user_id = app.current_user_id()`, computed in SQL. No user id is returned.
- `canUnlink` is `state <> 'unlinked' AND (owner OR (manager AND linkedByMe))`.
- `accounts` items are `MappedAccount`.
- `lastBatch` is `{ status, startedAt, finishedAt, inserted, duplicate } | null`.
- `running` is true when any batch of the connection is `running`.
- `forReview` is the count of the connection's `unposted` raw rows.
- There is no revoke-failure field (N23a, POLY-77).

It is built in `packages/import/src/list.ts` as `listConnections(tx, entityId)`, under `withSession`. It never selects a sealed column, `created_xid`, `linked_by_user_id`, a grant column or a request row. A non-member, or an id that is not a uuid, gets 404 `not_found`.

### `DELETE …/connections/{cid}` (unlink)

An owner on any link, or a manager on their own link; step-up for both.
- Order: the limit (`'unlink'` in `LimitedAction`, at the defaults), then the definer.
- If `id` or `cid` is not a uuid, the route calls the definer with the zero uuid for both. A stale step-up therefore answers 403 for any id, and anything else 404.
- Answers:
  - 202 `{ id, state: 'unlinking' }`;
  - 403 `step_up_required`;
  - 404 `not_found`, with one body for every "not yours" case and for a tombstone;
  - 429.
- It logs `connection.unlink_requested` with `entity_id` only.

All three handlers go in `registry.ts`, with strict schemas.

## 5. Matrix, lists and pins

**`unlink-connection`:**
- `"definer": "app.unlink_connection"`; `requires` unchanged.
- One probe, `"op": "update", "table": "public.provider_connection", "fresh": true`:
  - `sql`: `select app.unlink_connection(:entity, (select id from public.provider_connection where entity_id = :entity and linked_by_user_id = :owner and state = 'linked' limit 1))`;
  - `ownSql`: the same, with `:actor` in place of `:owner`.
- The fixture seeds one linked connection, with its grant, for each of `:owner` and `:manager` (`tests/db/helpers/import.ts`).
- The note reads: "manager: own links only, step-up; owner: any, step-up; enforced by: app.unlink_connection (step-up, then lock, then owner or own-linker manager; every refusal not_found)".

**`tests/db/matrix.test.ts`:**
- the active set and the count move by derivation;
- the `unresolved['unlink-connection']` pin is removed, and `relink-token`'s stays;
- the `fresh` set gains `unlink-connection`;
- `app.connection_request` joins `unlisted`, with a reason and a COVER entry (T12).

**`packages/ledger/export/lists.json`:**
- `state` and `unlinked_at` join `provider_connection`'s exported columns;
- `created_xid` is in no `poly_app` grant, so the test's own rule keeps it outside the list;
- `app.connection_request` joins `excludedTables`, with the reason "the revoke queue; its outcome is the connection's state and the audit trail".

**`packages/db/sql/definers.json`:**
- `app.unlink_connection(p_entity uuid, p_connection uuid)`: owner `poly_authz`, EXECUTE `["poly_app"]`;
- `app.finish_unlink()`: owner `poly_authz`, EXECUTE `["poly_worker"]`;
- `app.audit_connection_state()` and `app.audit_connection_request()`: owner `poly_govern`, EXECUTE `[]`.

**`infra/postgres/gate-check.sql`:**
- both `poly_authz` definers join the owner and grantee list;
- `app.unlink_connection(uuid,uuid)` joins `app_execute`;
- `app.connection_request` joins `tbls_read`;
- `trig` gains `provider_connection_40_state`, `provider_connection_51_audit_state`, `connection_request_50_audit` and `connection_request_91_no_truncate`.

**Drill:** the same four triggers join `infra/backup/restore-lib.sh` and `tests/db/drill-trigger-list.test.ts`. This is a list edit only.

**pgTAP:**
- `14_import.sql`;
- `02_rls_catalog.sql`;
- `11_poly_app_grants.sql` (two new SELECT columns for `poly_app`);
- `07_identity_marker.sql`.

**`tests/db/helpers/grants.ts`:** the full column pins for `poly_authz`, `poly_govern` and `poly_app` on `provider_connection`.

**`DB_AREAS` (tenancy):** every new `tests/db` file goes into `infra/ci/changes.mjs` and `tests/ci/db-areas.test.ts`.

## 6. Pages (frontend, from ux-194's design @ 7da6284d)

**Route and files:**
- route `/custodial-accounts/connections`, in `apps/web/src/routes/custodial-accounts/connections/{+page.server.ts,+page.svelte}`;
- components under `apps/web/src/lib/components/connections/`;
- `custodial-accounts/+page.svelte` gains the "Accounts · Connections" section row;
- no new sidebar item.

**What to build:** every state in `connections.html` except those listed under Omitted, with the design's texts. The data comes from §4's GET only.

**Omitted** (POLY-204 or POLY-77):
- Sync now, and its running, result, limit and failed states;
- the "Import schedule" line;
- the Settings schedule card;
- `#revoke-failing`. An `unlinking` connection shows only Unlinking.

**Controls.** Each control is absent, not disabled, when its flag is false; the database refuses regardless of what the page shows (N6).
- New connection: when `canLink` and `providers` is not empty. When `providers` is empty, the page shows the design's `#no-providers` state (ux-194 @ ed814089) for every role.
- Unlink…: when `canUnlink`.
- Change accounts…: when `canMap`, on linked cards only. Unlinking and unlinked cards are read-only for every role; the mapping API stays open on them (N28, S3), with no page control.

**Provider dialog:** it lists `providers` grouped by `group`, in the order bank, file, test, with each entry's `description`. A search box appears past six providers.

**Mapping step:**
- After the POST, each account's select defaults to Not tracked, unless a custodial account has the same last four.
- If the entity has no custodial accounts, every select offers only Not tracked.
- Save sends the existing PATCH per account: a mapped account sends `{ custodialAccountId, tracked: true }`, and Not tracked sends `{ custodialAccountId: null, tracked: false }`.
- Skip for now sends `{ custodialAccountId: null, tracked: false }` for every account, so nothing imports until the user chooses. A dialog closed without Save or Skip leaves the link's defaults (tracked, unmapped), drawn as `#unmapped` (ux-194 @ 93383971).

**Step-up:** on 403 `step_up_required`, link and unlink open the existing step-up dialog, then retry once.

**While unlinking:** while any connection is `unlinking`, the page re-reads the GET every 5 s for at most 2 minutes.

## 7. Tests qa can lift (each with what turns it red)

- **T1 (N13)** The mint refuses, with 42501 `job grant mint refused`:
  - a mint in a later transaction;
  - a row with a forced `created_xid` but a past `created_at`;
  - a row whose state is not `linked`.

  Positive: link and mint in one transaction succeed. Red if: the lookup drops any of the three terms.
- **T2 (N12, N14, N15)** `has_column_privilege` over every column, for `poly_app`, `poly_worker`, `poly_authz` and `poly_govern`, equals §1.2. An INSERT naming `created_xid` is refused 42501.
- **T3 (N7, N8)**
  - Every `LINKABLE_PROVIDERS` id is accepted under `staging`.
  - `fake-persona-999`, `FAKE`, `plaid`, `fake ` and `''` each answer 400 and write nothing.
  - A persona link carries its provider in three places, and the grant does not open under binding provider `fake`.
- **T4 (N9, N10)** The registry pins of §3 hold. A credential on `fake-persona-1` or on `fake-unregistered` is refused 23514.
- **T5 (N16, N17)** An owner unlinks a manager's link. In one commit:
  - `jobs = {connection_revoke}`;
  - state `unlinking`;
  - one open request;
  - one `connection.unlink_requested`.

  Afterwards, `enter_job('import_poll')` on that grant is refused 42501 `job grant refused`.
- **T6 (N2, N3)** Seven "not yours" cases answer 404 with byte-identical bodies, and no row or event changes:
  - a viewer;
  - a non-member;
  - a seat-locked caller;
  - a manager on another's link;
  - an unknown id;
  - another entity's connection;
  - a tombstone.

  A stale step-up answers 403 before any of them. Positive: a manager on their own link.
- **T7 (N20, N24)**
  - A re-request replaces the requester and writes one `connection.unlink_requested` with `repeat: true`.
  - Two concurrent unlinks give one transition, one open request, and one plain event plus one `repeat` event.
- **T8 (N21, N28)** The revoke job, run on `fake` and on `fake-persona-1`, leaves:
  - state `unlinked`, `unlinked_at` set, the sealed columns NULL;
  - no grant row, the request done, one `connection.unlinked`;
  - raw rows, batches, payloads and drafts, counted equal before and after;
  - a manager still able to post one raw row of the connection.
- **T9** Each of `finish_unlink`'s three refusals, asserting code and text.
- **T10 (N20)** The requester is demoted to viewer: `job_targets('connection_revoke')` returns 0 rows, and `enter_job` gives P0002. An owner re-requests, and the job finishes.
- **T11 (N22, N23)**
  - A fault-injecting adapter whose revoke throws: the fault fired once, the state stays `unlinking`, and the sealed columns, the grant row and the raw rows are unchanged.
  - A fault after `revoke()` and before the commit, then a re-run: `unlinked`, one `connection.unlinked`, `revoke()` called twice.
- **T12** `app.connection_request`: forced RLS, no PUBLIC grant, no privilege for any login role, TRUNCATE refused.
- **T13 (N5)** The GET's keys equal §4's sets at every depth, as a viewer and as an owner.
  - A viewer gets `canLink`, `canMap` and every `canUnlink` false.
  - A manager gets `canUnlink` true only on their own link.
- **T14** The DELETE route:
  - 403 before the step-up;
  - 202 after it;
  - 404 for a viewer, an outsider and a non-uuid;
  - 429 past the limit.
- **T15** The CHECKs refuse, with 23514, an `unlinked` row with `enc` set or with `unlinked_at` NULL.
- **T16 (N25)** As `poly_owner`, each of these is refused 42501 `connection state change refused`:
  - `unlinking→linked`;
  - `unlinked→linked`;
  - `unlinked→unlinking`;
  - `linked→unlinked`.

  The two allowed moves succeed.
- **T17 (N11)** With `APP_ENV=production`:
  - a manager's POST of `fake` or `fake-persona-1` answers 400 `invalid` and writes no row;
  - the GET's `providers` is `[]`, and the page shows no New connection control.

  Under `staging`, the same POST answers 201.
- **T18 (N27)** On a tombstone, `job_schedule` returns nothing for either job, and `enter_job` and `mint_job_grant` are refused.
- **e2e:**
  - a manager creates a custodial account, connects persona 1, maps one account, leaves one Not tracked, and sees them listed;
  - the manager unlinks and sees Unlinking, then Unlinked, with the For review rows kept;
  - a viewer sees the list with no controls.

## 8. Build split (one PR)

It must be one PR: the migration, the matrix row, `gate-check.sql`, the drill list and the routes are pinned against each other.

| Sub-issue | Owner | Paths |
|---|---|---|
| backend | backend-lead | `packages/db/migrations/0045_*.sql`, `0046_*.sql`, `meta/`, `packages/db/src/schema/import.ts`, `packages/db/src/schedule.ts`, `packages/db/sql/definers.json`, `packages/import/src/{adapter,adapters,link,unlink,list,ingest,index}.ts`, `packages/import/src/personas/index.ts`, `packages/import/tests/types/seam.ts`, `apps/worker/src/jobs/{connection-revoke,index}.ts`, `apps/web/src/routes/api/v1/entities/[id]/connections/**`, `apps/web/src/lib/api/{schemas,registry}.ts`, `apps/web/src/lib/server/rate-limit.ts`, `layers.json`, `packages/tenancy/permission-matrix.json`, `packages/ledger/export/lists.json`, `infra/postgres/gate-check.sql`, `infra/backup/restore-lib.sh` |
| frontend | frontend-lead | `apps/web/src/routes/custodial-accounts/connections/**`, `apps/web/src/routes/custodial-accounts/+page.svelte`, `apps/web/src/lib/components/connections/**`, and their unit tests |
| qa | qa-engineer | `tests/db/*`, `tests/db/helpers/*`, `tests/db/pgtap/*`, `tests/layers/fixtures/36-reserved-literal/*`, `infra/ci/changes.mjs`, `tests/ci/db-areas.test.ts`, `apps/worker/src/jobs/connection-revoke.test.ts`, `packages/import/src/*.test.ts` (registry), `apps/web/tests/e2e/connections*.ts` |

## 9. Staging check (the lead, after merge and deploy)

1. Confirm the box runs the merge sha. On a Person entity where you are a manager or owner, make sure at least one custodial account exists; create one if not.
2. Go to Custodial Accounts → Connections → New connection, and choose Persona 1 (in the Test data group). Complete the step-up. Map Everyday Checking and at least one other account, then Save. An account left Not tracked imports nothing.
3. The poll runs when the worker starts, then hourly. Restart the worker container to avoid the wait.
4. It passes when all of these hold:
   - the card shows a last batch `done` with `inserted > 0`;
   - For review lists rows from the last 30 days for every tracked account;
   - `SELECT provider_account_id, count(*), min(posted_date), max(posted_date) FROM raw_transaction WHERE connection_id = '<id>' GROUP BY 1` gives one row per tracked account, spanning about 30 days.
5. Optional: unlink a second persona link. It shows Unlinked within about a minute, and its rows stay.

## After green (architect)

The ARCH pass covers:
- §3.1: the `provider_connection` row (state, the tombstone, `created_xid`, and the unlink flow, which replaces "then deletes the row"), the `app.job_grant` row, and a new `app.connection_request` row;
- §3.3: the `connection_revoke` job and the two definers;
- §2.3: the registry, with POLY-201's wording.
