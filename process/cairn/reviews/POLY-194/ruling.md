---
kind: ruling
issue: POLY-194
sub-issue: POLY-194a
author: architect
base: e41f815f
---
# POLY-194 ruling (architect): link from the UI, unlink through a worker job

Scope after the cut (POLY-194 @ e41f815f): criteria 1, 2, 5 and 6, the staging check, and the carried items. Sync now and the schedule are POLY-204; the page shows neither control. Inputs: `inventory.md` @ d8f366c4; the lead's decisions in the dispatch and on the cut (Q1 form (a), Q2 tombstone, Q3 per entity). seceng-194's conditions and ux-194's design fold in as addenda; nothing here waits on them except §6's page paths. Every claim is read from the tree at e41f815f; nothing was run. Claims no run backs are tagged (unmeasured).

## 0. Decisions in force

| # | Decision | Form ruled here |
|---|---|---|
| D1 | Unlink keeps every imported row | Tombstone in place: `provider_connection.state` `linked` → `unlinking` → `unlinked`; sealed columns cleared; `job_grant` row deleted; no row of `provider_account`, `import_batch`, `raw_transaction`, payload, `draft` or `rule` is touched. No FK changes |
| D1 order | grant first, provider revoke by a worker job, then the end state | `app.unlink_connection` narrows the grant's `jobs` to `{connection_revoke}` in the request transaction, so polling stops at that commit. The worker's `connection_revoke` job enters through `enter_job` on that grant, revokes at the provider, then calls `app.finish_unlink()`, which clears the credential, deletes the grant and sets `unlinked`, in one transaction |
| D2 | `created_xid` | §1.1. Hand-written column, not in the drizzle schema |
| D3 | Matrix | `unlink-connection` goes active: `app.unlink_connection` is created under exactly that name. `relink-token` stays inactive (`requires: app.relink_connection` unchanged): relink is not in these criteria; a token refresh is POLY-193's |
| D4 | `job_grant` key | Stays `connection_id`. Revoked rows are not kept: `finish_unlink` deletes the row. A link always inserts a new connection, and a tombstone is never re-linked, so a new grant can never sit beside a revoked one. `revoked_at` stays (unused, always NULL); every reader already requires it NULL |
| D6 | Persona linking | §3 |
| channel | Request channel shaped for POLY-204 | `app.connection_request`, `kind` CHECK `('revoke','sync')` now; only `revoke` has a writer in this loop |

## 1. Database: migrations 0045 (drizzle, generated) and 0046 (custom)

Same split as 0037/0038. 0045 holds what the drizzle schema (`packages/db/src/schema/import.ts`) describes; 0046 holds everything hand-written. Both run as `poly_migrator` with `SET ROLE poly_owner`.

### 1.1 Tables and columns (0045, except `created_xid`)

- `provider_connection` gains:
  - `state text NOT NULL DEFAULT 'linked'`, CHECK `provider_connection_state_check`: `state IN ('linked','unlinking','unlinked')`;
  - `unlinked_at timestamptz`;
  - CHECK `provider_connection_unlinked_check`: `(state = 'unlinked') = (unlinked_at IS NOT NULL) AND (state <> 'unlinked' OR enc IS NULL)`.
- `provider_connection_no_credential_check` is replaced by: `(source_type NOT IN ('file','manual') AND provider <> 'fake' AND provider !~ '^fake-') OR enc IS NULL`. Every fake id is `fake` or starts `fake-`. The registry test in §3 pins that each persona id starts `fake-`, so a new persona needs no migration.
- `app.connection_request`:
  - columns: `id uuid PK DEFAULT gen_random_uuid()`, `entity_id uuid NOT NULL`, `connection_id uuid NOT NULL`, `kind text NOT NULL`, `requested_by_user_id uuid NOT NULL`, `requested_at timestamptz NOT NULL DEFAULT now()`, `done_at timestamptz`;
  - CHECK `connection_request_kind_check`: `kind IN ('revoke','sync')`;
  - FK `connection_request_connection_fk`: `(entity_id, connection_id)` → `provider_connection (entity_id, id)`, NO ACTION;
  - FK `connection_request_requested_by_fkey` → `user(id)`, NO ACTION;
  - unique partial index `connection_request_open_key` on `(connection_id, kind) WHERE done_at IS NULL`.
- **`created_xid` (0046, hand-written, first statement after the grants header):** `ALTER TABLE public.provider_connection ADD COLUMN created_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id();`. It is in no INSERT or UPDATE grant of any role, and stays out of the drizzle schema, so no code can name it. Existing rows take the migration's xid, which can never match a later transaction.
- 0046 also: `ALTER TABLE app.connection_request ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`; `REVOKE ALL … FROM PUBLIC`; `connection_request_91_no_truncate` (`app.refuse_truncate()`, ENABLE ALWAYS); `tx_identity_connection_revoke_check`: `kind <> 'system:connection_revoke' OR job_connection_id IS NOT NULL`.

### 1.2 Grants and policies (0046)

- **`poly_authz` on `provider_connection`:**
  - `REVOKE SELECT ON public.provider_connection FROM poly_authz`;
  - `GRANT SELECT (id, entity_id, created_at, provider, source_type, linked_by_user_id, link_health, state, unlinked_at, created_xid)`;
  - `GRANT UPDATE (state, unlinked_at, enc, ciphertext, key_id, alg_version)`;
  - policy `provider_connection_authz_update FOR UPDATE TO poly_authz USING (true) WITH CHECK (true)`.
  - `provider_connection_authz_read` stays as it is.
- **`poly_authz` on `app.job_grant`:** `GRANT UPDATE (jobs), DELETE`; policies `job_grant_authz_update` (FOR UPDATE, USING and WITH CHECK `true`) and `job_grant_authz_delete` (USING `true`).
- **`poly_authz` on `app.connection_request`:** `GRANT SELECT, INSERT, UPDATE (requested_by_user_id, requested_at, done_at)`; policies for SELECT, INSERT and UPDATE `TO poly_authz`, each `true`. No login role holds any privilege on it.
- **`poly_app`:** `GRANT SELECT (state, unlinked_at) ON public.provider_connection`. The INSERT grant is unchanged: `state` takes its default, and `created_xid` is in no grant.
- **`poly_worker`:** unchanged. Its SELECT policy on the connection, which needs the marker's scope plus `has_role(…,'manager')`, is how the revoke job reads the sealed columns.

### 1.3 Definers (0046), owner `poly_authz`, `SET search_path = ''`

**`app.mint_job_grant`, replaced:** the body is 0038's with one change. `c.xmin = pg_current_xact_id()::xid` becomes `c.created_xid = pg_catalog.pg_current_xact_id()`. The text stays `job grant mint refused` (42501).

**`app.job_targets(text)`, replaced.** It returns the same columns, as a UNION of two branches.
- **`import_poll`:** 0043's body plus `AND c.state = 'linked'`.
- **`connection_revoke`:**
  - Returns `(c.entity_id, r.requested_by_user_id, c.id)` from `provider_connection c` joined to `app.connection_request r`. The join is on `r.connection_id = c.id AND r.entity_id = c.entity_id AND r.kind = 'revoke' AND r.done_at IS NULL`.
  - Rows qualify only where `c.state = 'unlinking'`, the requester's user row exists, the requester holds a `manager` or `owner` membership on the entity, and `NOT app.seat_locked(c.entity_id, r.requested_by_user_id)`.
  - The principal is the user who asked for the unlink, not the linker. A linker who has lost standing cannot strand the revoke.
- **Any other job name:** 0 rows.

**`app.enter_job`, replaced.** The body is 0038's with one change: K2 becomes `p_job NOT IN ('import_poll', 'connection_revoke')`. Every text and the order of checks stay the same.

**`app.job_schedule(text)`, replaced.** The body is 0038's with one change: `WHERE p_job IN ('import_poll', 'connection_revoke') AND …`. It keeps its seven columns.

**`app.unlink_connection(p_entity uuid, p_connection uuid) RETURNS void`** (plpgsql, VOLATILE). EXECUTE `poly_app` only. It has no exact-call guard: it is a user action like `begin_export`, not an identity definer, and the matrix probe composes it. Checks run in this order, each refusing as shown:

| Step | Check | Refusal |
|---|---|---|
| 1 | `app.current_user_id()` is NULL, or the marker's kind is not `session` | `no user in context`, 42501 |
| 2 | `NOT app.step_up_fresh()` | `step_up_required`, 42501 |
| 3 | `SELECT … FROM provider_connection WHERE id = p_connection AND entity_id = p_entity FOR UPDATE` finds no row | `not_found`, P0001 |
| 4 | `app.seat_locked(p_entity, caller)` | `not_found`, P0001 |
| 5 | The caller is not an owner, and is not a manager with `linked_by_user_id = caller`: `NOT (app.has_role(p_entity,'owner') OR (app.has_role(p_entity,'manager') AND linked_by_user_id = caller))` | `not_found`, P0001 |
| 6 | `state = 'unlinked'` | `not_found`, P0001 |

After the checks, in this order:
- (a) `UPDATE app.job_grant SET jobs = ARRAY['connection_revoke'] WHERE connection_id = p_connection AND entity_id = p_entity`. If no row is updated: `job grant missing`, XX000. This cannot happen, because the grant is minted in the link transaction.
- (b) `UPDATE provider_connection SET state = 'unlinking' WHERE id = p_connection AND state = 'linked'`.
- (c) Upsert the open `revoke` request: `INSERT … ON CONFLICT (connection_id, kind) WHERE done_at IS NULL DO UPDATE SET requested_by_user_id = EXCLUDED.requested_by_user_id, requested_at = now()`.

Calling it again on an `unlinking` connection re-stamps the requester. An owner can use this to restart a revoke whose earlier requester has lost standing.

**`app.finish_unlink() RETURNS void`** (plpgsql). EXECUTE `poly_worker` only, with an exact-call guard. Checks run in this order:

| Step | Check | Refusal |
|---|---|---|
| 1 | The call text is not `SELECT app.finish_unlink()` | `an identity definer must be called on its own`, 42501 |
| 2 | The marker's kind is not `system:connection_revoke` | `finish_unlink needs a connection_revoke job`, 42501 |
| 3 | The connection `app.job_connection_id()` (with `app.job_entity_id()`), locked `FOR UPDATE`, is not in state `unlinking` | `connection is not unlinking`, 42501 |

After the checks, in one transaction:
- set `state = 'unlinked'` and `unlinked_at = now()`, and set `enc`, `ciphertext`, `key_id` and `alg_version` to NULL;
- `DELETE FROM app.job_grant WHERE connection_id = … AND entity_id = …`;
- `UPDATE app.connection_request SET done_at = now() WHERE connection_id = … AND kind = 'revoke' AND done_at IS NULL`.

The function takes no argument: the connection comes from the marker alone.

### 1.4 Audit (0046), owner `poly_govern`

`app.audit_connection_state()` is built like `audit_connection_linked`, with the same `v_actor` expression. It fires from trigger `provider_connection_51_audit_state`: AFTER UPDATE OF `state` ON `provider_connection`, FOR EACH ROW, WHEN `OLD.state IS DISTINCT FROM NEW.state`, ENABLE ALWAYS.

| Transition | Kind | Payload |
|---|---|---|
| `NEW.state = 'unlinking'` | `connection.unlink_requested` | `{connection_id, provider}` |
| `NEW.state = 'unlinked'` | `connection.unlinked` | `{connection_id, provider}` |

Neither payload carries a grant, a hash or a sealed column. A re-stamp writes nothing: the state does not change.

## 2. Worker

- `packages/db/src/schedule.ts`: `readSchedule(job: 'import_poll' | 'connection_revoke')`, the job passed as `$1`. `layers.json` `confined` for `schedule.ts` becomes `["apps/worker/src/jobs/import-poll.ts", "apps/worker/src/jobs/connection-revoke.ts"]`.
- **`packages/import/src/unlink.ts`:**
  - `unlinkConnection(tx, entityId, connectionId)`: the web side. It runs `SELECT app.unlink_connection($1, $2)` and maps 42501 `step_up_required` to `StepUpRequired`, and P0001 `not_found` to a new `ConnectionNotFound`. Anything else propagates.
  - `revokeConnection(tx, credentialOpener, target)`: the worker side. It reads `provider, enc, ciphertext, key_id, alg_version` of the marker's connection (0 rows throws). It then calls `adapterFor(provider, credentialOpener).revoke(sealed | null)`; the credential is `null` when `enc` is NULL. Last it runs `SELECT app.finish_unlink()`.
  - An adapter's `revoke` must be idempotent: revoking a revoked credential succeeds. This is stated on `ImportAdapter.revoke` in `adapter.ts`.
- Reserved literals in `layers.json`: `unlink_connection` → `packages/import/src/unlink.ts`; `finish_unlink` → `packages/import/src/unlink.ts`. Fixtures go under `tests/layers/fixtures/36-reserved-literal/`, one pass and one fail each.
- **`apps/worker/src/jobs/connection-revoke.ts`**, shaped like `pollOne`:
  - two openers: the grant opener stays in the module, the credential opener goes to `revokeConnection`;
  - `withSystem('connection_revoke', target, grant, (tx) => revokeConnection(…))` runs inside `grantOpener.use`;
  - a failing target logs `connection_revoke.target` at error with `entity_id`, `connection_id` and `err`, and stays `unlinking`; the next tick retries it;
  - it returns `{ targets, revoked, failed }`.
- `jobs/index.ts`: `{ name: 'connection_revoke', everyMs: 60_000, run: … }`.
- A poll that entered before the unlink committed may finish after it. Its rows are kept like every other row; this is accepted.

## 3. Persona linking (the adapter registry)

- **`packages/import/src/adapters.ts` is the one registry.** It exports:
  - `LINKABLE_PROVIDERS: readonly { id: string; name: string }[]`: `fake` plus one entry per `PERSONAS` key, in that order, built from `PERSONAS` and never typed out as a list;
  - `discoveredAccounts(provider): ProviderAccountInfo[]`: `FAKE_ACCOUNTS` for `fake`, `personaAccounts(profile)` for a persona; an unknown id throws `TypeError`;
  - `isLinkableProvider(id): boolean`.
- Display names are ux-194's texts. Add a `name` to `PersonaProfile` if the design wants one per persona.
- `adapterFor` in `ingest.ts` keeps its dispatch, and reads the same registry.
- **`linkFake(tx, scope, recipient, provider)`:** the fourth argument is required. The connection insert uses `provider`; the accounts come from `discoveredAccounts(provider)`; the seal binding carries `provider`. Everything else is unchanged. `packages/import/tests/types/seam.ts` is updated.
- **`linkBody` (`schemas.ts`):** `z.strictObject({ provider: z.enum(LINKABLE_PROVIDERS.map((p) => p.id) as [string, ...string[]]) })`. Any other value answers 400. The route passes `body.provider` to `linkFake`.

## 4. Web API

| Route | Who | Answers |
|---|---|---|
| `GET /api/v1/entities/{id}/connections` (new handler in the existing file) | viewer+ | 200 `{ canLink, providers: LINKABLE_PROVIDERS, connections: [...] }`. Each connection: `{ id, provider, providerName, sourceType, linkHealth, state, linkedAt, unlinkedAt, linkedByMe, canUnlink, accounts: MappedAccount[], running, lastBatch: { status, startedAt, finishedAt, inserted, duplicate } \| null, forReview }`. Non-member or non-uuid: 404 `not_found` |
| `POST …/connections` | manager+ | unchanged, except the body (§3) |
| `DELETE /api/v1/entities/{id}/connections/{cid}` | owner; manager on own links | 202 `{ id, state: 'unlinking' }`; 403 `step_up_required`; 404 `not_found`; 429 |

How the GET fills its fields:
- `canLink` is `has_role(id,'manager')`.
- `linkedByMe` is `linked_by_user_id = app.current_user_id()`, computed in SQL. The user id is never returned.
- `canUnlink` is `state = 'linked' AND (has_role(id,'owner') OR (has_role(id,'manager') AND linkedByMe))`.
- `running` is true when any batch of the connection is `running`.
- `forReview` is the count of the connection's `unposted` raw rows.
- It is built in `packages/import/src/list.ts` as `listConnections(tx, entityId)`, under `withSession`. It never selects a sealed column, `created_xid`, `linked_by_user_id` or a request row.

How the DELETE runs:
- The order is the limit (`'unlink'`, added to `LimitedAction`), then the definer.
- A non-uuid `id` or `cid` calls `unlinkConnection` with the zero uuid for both. A stale step-up therefore answers 403 the same way, and a fresh one answers 404.
- Logs: `connection.unlink_requested` at info, with `entity_id` only.

Every handler goes in `registry.ts`, with strict response schemas.

## 5. Matrix, lists and pins

- **`unlink-connection`:**
  - `definer: "app.unlink_connection"`, `requires` unchanged, `tables` unchanged.
  - One write probe, `"op": "update", "table": "public.provider_connection", "fresh": true`:
    - `sql`: `select app.unlink_connection(:entity, (select id from public.provider_connection where entity_id = :entity and linked_by_user_id = :owner and state = 'linked' limit 1))`;
    - `ownSql`: the same, with `:actor` in place of `:owner`.
  - The fixture seeds one linked connection, with its grant, for each of `:owner` and `:manager` (qa: `tests/db/helpers/import.ts`).
  - The cells stay as they are. The note gains: "enforced by: app.unlink_connection (step-up, then lock, then owner or own-linker manager; every refusal not_found)".
- **`tests/db/matrix.test.ts`:**
  - `unlink-connection` joins `ACTIVE_AFTER_POLY_107`, and the title count goes to eighteen;
  - the `unresolved['unlink-connection']` pin is removed; the `relink-token` pin stays;
  - the `fresh` set becomes `[export-books, link-connection, unlink-connection]`;
  - `app.connection_request` joins `unlisted`, with a reason and a COVER entry naming its catalog test (§7 T12).
- **`packages/ledger/export/lists.json`:** `state` and `unlinked_at` join `public.provider_connection`'s exported columns. `created_xid` is in no `poly_app` grant, so it is outside the list by the test's own rule. `app.connection_request` joins `excludedTables` with the reason "the revoke queue; its outcome is the connection's state and the audit trail". The "exactly the six" test becomes seven.
- **`packages/db/sql/definers.json`:**
  - `app.unlink_connection(p_entity uuid, p_connection uuid)`: owner `poly_authz`, EXECUTE `["poly_app"]`;
  - `app.finish_unlink()`: owner `poly_authz`, EXECUTE `["poly_worker"]`;
  - `app.audit_connection_state()`: owner `poly_govern`, EXECUTE `[]`.
- **`infra/postgres/gate-check.sql`:** both definers join the owner/grantee list; `app.unlink_connection(uuid,uuid)` joins `app_execute`; `app.connection_request` joins `tbls_read` (no runtime login role reads it); the triggers `provider_connection_51_audit_state` and `connection_request_91_no_truncate` join `trig`.
- **Drill:** the same two triggers join the list in `infra/backup/restore-lib.sh` and `tests/db/drill-trigger-list.test.ts`. That is a list edit only, so devops is not needed.
- **pgTAP:**
  - `14_import.sql`: the new table, columns, CHECKs and triggers;
  - `02_rls_catalog.sql`: forced RLS on `app.connection_request`;
  - `11_poly_app_grants.sql`: poly_app's two new SELECT columns;
  - `07_identity_marker.sql`: the new CHECK.
- **`infra/ci/changes.mjs` `DB_AREAS` (tenancy) and `tests/ci/db-areas.test.ts`:** every new `tests/db` file.

## 6. Pages (frontend, after ux-194's design)

- The page path, dialogs and texts are ux-194's. The data comes from §4's GET only.
- Controls come from `canLink` and `canUnlink`; the database refuses regardless.
- Link and unlink use the existing step-up dialog on a 403 `step_up_required`, then retry once.
- The connect dialog has three steps:
  - choose the provider from `providers`;
  - POST;
  - map each returned account with the existing PATCH, or leave it untracked.
- The page shows no Sync now and no schedule control.
- `unlinking` is shown as pending; the page re-reads the GET until the state leaves `unlinking`, at most every 5 s for 2 minutes.

## 7. Tests qa can lift (each with what turns it red)

- **T1** `mint_job_grant` refuses a connection inserted in an earlier transaction (42501 `job grant mint refused`). Red if: the check reads anything but `created_xid`.
- **T2** No login role can write `created_xid`: an INSERT naming it as `poly_app` fails with 42501. `poly_authz`'s privileges on `provider_connection` are exactly the ten SELECT columns plus the six UPDATE columns (`has_column_privilege` over every column). Red if: a table-level SELECT returns.
- **T3** The link route accepts every `LINKABLE_PROVIDERS` id and answers 400 for `fake-persona-999` and `Fake`. A persona link inserts that persona's accounts, and the sealed grant opens under the binding that carries its provider. Red if: the body is a typed literal list.
- **T4** Every `PERSONAS` key matches `^fake-`, and `provider_connection_no_credential_check` refuses a credential on `fake-persona-1` (23514). Red if: the CHECK names `fake` alone.
- **T5** Unlink as an owner on a manager-linked connection: in that one commit, `jobs = {connection_revoke}`, state `unlinking`, one open `revoke` request, one `connection.unlink_requested` event. Then `enter_job('import_poll', …)` on that grant gives 42501 `job grant refused`.
- **T6** Refusals, each asserting SQLSTATE and message:
  - viewer gets `not_found`;
  - a manager on another's link gets `not_found`;
  - an outsider gets `not_found`;
  - a locked owner gets `not_found`;
  - a stale step-up gets `step_up_required` before any of the above, even for a missing connection id;
  - an already `unlinked` connection gets `not_found`.

  Positive case: a manager on their own link succeeds.
- **T7** A second unlink on an `unlinking` connection re-stamps the requester and writes no audit event.
- **T8** The revoke job, run through `connection-revoke.ts` against a fake and against `fake-persona-1`:
  - state `unlinked`, `unlinked_at` set, all four sealed columns NULL;
  - no `job_grant` row; the request `done_at` set; one `connection.unlinked` event;
  - every raw row, batch, payload and draft of the connection is still present, counted before and after.
- **T9** `finish_unlink` refusals:
  - under an `import_poll` marker it gives 42501 `finish_unlink needs a connection_revoke job`;
  - on a `linked` connection it gives 42501 `connection is not unlinking`;
  - a composed call gives 42501 `an identity definer must be called on its own`.
- **T10** If the requester loses manager before the job runs, `job_targets('connection_revoke')` gives 0 rows and the state stays `unlinking`. An owner's re-unlink then lets the job finish.
- **T11** The worker: a throwing `revoke` leaves the connection `unlinking`, logs `connection_revoke.target`, and the next run succeeds. Unit test, with a mocked schedule as in `import-poll.test.ts`.
- **T12** `app.connection_request`: forced RLS, no PUBLIC grant, no privilege for any login role, TRUNCATE refused.
- **T13** The GET as a viewer: every field is present; `canLink` and `canUnlink` are false; no key named `linkedByUserId`, `enc`, `ciphertext`, `keyId` or `createdXid` at any depth. As a manager, `canUnlink` is true only on their own link.
- **T14** The DELETE route: 403 then 202 after step-up; 404 for a viewer, an outsider and a non-uuid; 429 past the limit.
- **T15** The CHECKs: `state = 'unlinked'` with `enc` set, or with `unlinked_at` NULL, gives 23514.
- **e2e** As a manager: connect persona 1, map one account, leave one untracked, see the accounts listed; unlink, see Unlinking then Unlinked, with the For review rows still there. As a viewer: the list with no controls.

## 8. Build split (one PR)

It must be one PR. The migration, the matrix row, `gate-check.sql`, the drill list and the routes are pinned against each other, and any subset fails CI.

| Sub-issue | Owner | Paths |
|---|---|---|
| backend | backend-lead | `packages/db/migrations/0045_*.sql`, `0046_*.sql`, `meta/`, `packages/db/src/schema/import.ts`, `packages/db/src/schedule.ts`, `packages/db/sql/definers.json`, `packages/import/src/{adapter,adapters,link,unlink,list,ingest,index}.ts`, `packages/import/src/personas/{index,profile}.ts`, `packages/import/tests/types/seam.ts`, `apps/worker/src/jobs/{connection-revoke,index}.ts`, `apps/web/src/routes/api/v1/entities/[id]/connections/**`, `apps/web/src/lib/api/{schemas,registry}.ts`, `apps/web/src/lib/server/rate-limit.ts`, `layers.json`, `packages/tenancy/permission-matrix.json`, `packages/ledger/export/lists.json`, `infra/postgres/gate-check.sql`, `infra/backup/restore-lib.sh` |
| frontend | frontend-lead | the page and component paths from ux-194's design (under `apps/web/src/routes/` and `apps/web/src/lib/components/`) and their unit tests |
| qa | qa-engineer | `tests/db/*` (new files plus the pins in §5), `tests/db/helpers/*`, `tests/db/pgtap/*`, `tests/layers/fixtures/36-reserved-literal/*`, `infra/ci/changes.mjs`, `tests/ci/db-areas.test.ts`, `apps/worker/src/jobs/connection-revoke.test.ts`, `apps/web/tests/e2e/connections*.ts` |

Order:
1. qa publishes the seam (the T-list file names) and greens T1 and T2 against a thin 0045/0046 first (created_xid alone).
2. Backend builds the rest.
3. Frontend starts on the GET's shape, which this ruling fixes.

## 9. Staging check (the lead, after merge and deploy)

1. Confirm the box runs the merge sha, then open the connect screen on a Person entity where you are manager or owner.
2. Choose Persona 1, complete the step-up, and map Everyday Checking to a custodial account. Leave the others tracked.
3. The poll runs at worker start and then hourly. To avoid the wait, restart the worker container; its jobs run once at start.
4. Pass:
   - the connection shows a last batch `done` with `inserted > 0`;
   - For review lists rows dated within the last 30 days (the poll's window) for the four persona accounts;
   - in SQL, `SELECT provider_account_id, count(*), min(posted_date), max(posted_date) FROM raw_transaction WHERE connection_id = '<id>' GROUP BY 1` gives four rows spanning about 30 days.
5. Optional: unlink a second persona link. It shows Unlinked within about a minute, and its rows stay.

## 10. Open points for seceng-194 and the lead

- **S1** The worker's import-table policies check the scope, not the job kind. So under a `connection_revoke` marker the worker could write import rows for the connection being unlinked: the same scope `import_poll` had, for a connection that is about to stop. A term `app.job_kind() = 'system:import_poll'` on the INSERT and UPDATE policies would close it, at about 10 policies. seceng rules whether it is needed.
- **S2** Fake providers are linkable in every mode today (`fake` was, before this loop). Persona data in a production book is a product risk, not a boundary. My recommendation is a follow-up: hide `fake*` outside development and staging when POLY-77 brings the first real provider.
- **S3** Mapping stays open on an unlinked connection's accounts. It changes which custodial account historical rows resolve to, which can be legitimate. The page shows no control.

## After green (architect)

ARCH pass:
- §3.1: the `provider_connection` row (state, tombstone, `created_xid`, the unlink flow, replacing "then deletes the row"), the `app.job_grant` row (narrowed at unlink, deleted at finish), and a new `app.connection_request` row;
- §3.3: the `connection_revoke` job and the three definers;
- §2.3: the registry, with POLY-201's wording.

## Addendum A1: seceng-194's form conditions (1) to (5)

- **(1)** Already ruled. The state name stays `linked`; seceng's `active` is the same state. `job_schedule` joins `job_targets`, so the state terms of §1.3 bind it too.
- **(2) and (3)** Already ruled: `connection_request.requested_by_user_id` comes from `current_user_id()`, a re-request re-stamps it, and `finish_unlink` takes no argument.
- **(3), one-way states, added.** The invoker trigger `provider_connection_40_state` runs BEFORE UPDATE OF `state` ON `provider_connection`, ENABLE ALWAYS, owner `poly_owner`. It refuses any change other than `linked` → `unlinking` or `unlinking` → `unlinked`, with 42501 `connection state is one-way`. It joins `gate-check.sql` `trig`, the drill list and pgTAP 14.
  - T16: `unlinking` → `linked`, `unlinked` → `unlinking` and `linked` → `unlinked` are each refused with that code and text, even as `poly_owner`.
- **(4) No import row commits after the unlink commits, added.** `enter_job` takes `PERFORM 1 FROM public.provider_connection WHERE id = p_connection AND entity_id = p_entity FOR SHARE` right after the K2 check and before the grant check. A poll that has entered therefore holds the row until it commits, and `unlink_connection`'s `FOR UPDATE` (step 3) waits for it. A poll that enters after the unlink commits reads the narrowed grant and is refused.
  - `poly_authz` holds UPDATE on columns of the table and the `authz_update` policy, which the lock needs.
  - Cost: an unlink waits out a running poll, a matter of seconds for the fakes (unmeasured).
  - T17: open a poll transaction past `enter_job` and start the unlink in a second session; the unlink blocks. Commit the poll; the unlink completes. The poll's batch commit time is earlier than the unlink's. Then `enter_job('import_poll')` gives 42501 `job grant refused`.
- **(5)** Already ruled: step 2 asks every caller for a fresh step-up. The matrix note for `unlink-connection` reads "manager: own links only, step-up; owner: any, step-up".

## Addendum A2: reconciled with seceng's conditions @ 975d26d4, and the lead's N11 pick

- **A1(3) text.** The one-way trigger raises 42501 `connection state change refused` (N25's text), and A1's `connection state is one-way` is withdrawn. The pairs are as A1 lists them, and the trigger is still named `provider_connection_40_state`. T16 asserts N25's text.
- **A1(4) withdrawn.** Seceng adopted the base ruling's form for a poll in flight (N18): `enter_job` takes no `FOR SHARE`, and T17 is dropped. N17 is the guard.
- **N20 re-stamp audit, replacing T7's "writes no audit event".** A re-stamp writes `connection.unlink_requested` with payload `{connection_id, provider, repeat: true}`.
  - It comes from the `poly_govern` trigger `connection_request_50_audit`: AFTER UPDATE OF `requested_by_user_id` ON `app.connection_request`, FOR EACH ROW, `kind = 'revoke'`, ENABLE ALWAYS.
  - It reads `provider` through a `poly_govern` column grant `SELECT (id, entity_id, provider)` on `provider_connection`, with a FOR SELECT policy `TO poly_govern`.
  - The trigger joins `definers.json`, `gate-check.sql` `trig` and the drill list.
- **N11, picked by the lead.** A fake-family id is `fake`, or starts with `fake-`.
  - With `APP_ENV=production`, the POST link route answers 400 `invalid_body` for a fake-family id, after the body parse and before the limit (the same answer as an unknown id).
  - The GET's `providers` omits fake-family ids. It is then empty in production, and `canLink` is unchanged.
  - The mode is read through `loadConfig('web')`, as `recipient.ts` reads it.
  - Test: the route as manager with `APP_ENV=production` answers 400 for `fake` and `fake-persona-1` and writes nothing. The same request under `staging` answers 201.
- **Unchanged:** names (`linked`, `finish_unlink`, `connection.unlinked`), no exact-call guard on `unlink_connection`, an unlinked connection answers 404, N23 retry-only (N23a is POLY-77's), and S1 is not needed.
