---
kind: review
issue: POLY-194
sub-issue: POLY-194a
author: architect
base: dc5de0bc
---
# POLY-194 inventory (architect)

Read at dc5de0bc. Nothing run; every "exists" / "missing" below is a grep or a file read.

## 1. What exists today

| Area | Exists | Where |
|---|---|---|
| Tables | `provider_connection`, `provider_account`, `import_batch`, `raw_transaction`, `raw_transaction_payload`, `app.job_grant` (PK `connection_id`, `revoked_at` column, cascades with its connection) | 0037; rules 0038; `raw_transaction.status` now `unposted`/`posted` (0039) |
| FKs that block a DELETE of a connection | `import_batch_connection_fk`, `raw_transaction_account_fk`, `raw_transaction_batch_fk` (NO ACTION). Behind them `draft_raw_fk`, `rule_source_raw_fk` (0039) and `raw_transaction_payload_raw_fk` hold the raw rows; `raw_transaction_90_frozen` refuses deleting a posted row | 0037, 0038 §8, 0039 |
| Link | `linkFake(tx, {entityId}, recipient)`: inserts `'fake'`, the three `FAKE_ACCOUNTS`, mints a grant sealed with `provider: 'fake'` | `packages/import/src/link.ts` |
| Mapping | `mapAccount`, route `PATCH …/provider-accounts/[pa]` | `link.ts`; `apps/web/src/routes/api/v1/entities/[id]/provider-accounts/[pa]/+server.ts` |
| Link route | `POST /api/v1/entities/[id]/connections` only (no GET). Body `linkBody = { provider: z.literal('fake') }` | `connections/+server.ts`; `apps/web/src/lib/api/schemas.ts:87`; `registry.ts:199` |
| Adapter registry | `adapterFor(provider)` in `ingest.ts` (fake, then `personaAdapterFor`); `PERSONAS` record keyed by id (`fake-persona-1`); `personaAccounts(profile)`. Every adapter has `revoke(cred)`; fake and persona are no-ops | `ingest.ts:21`, `personas/index.ts`, `adapter.ts:50` |
| Poll | `importPoll`: `readSchedule()` (`app.job_schedule('import_poll')`), per target opens the grant, `withSystem('import_poll', …)`, `ingest` over the last 30 days; every 3 600 000 ms, fixed, all connections | `apps/worker/src/jobs/import-poll.ts`, `jobs/index.ts`, `packages/db/src/schedule.ts` |
| Job entry | `app.enter_job` K2 list = `('import_poll')`; `app.job_targets` (0043 body: `import_poll` only, `link_health='ok'`, linker manager+, not `seat_locked`); `app.job_schedule` (seven columns, pinned) | 0038, 0043 |
| `mint_job_grant` | checks `c.xmin = pg_current_xact_id()::xid`; `poly_authz` holds table-level SELECT on `provider_connection` (sealed columns included) | 0038 §6 |
| Worker queue for web requests | **none**. The only web→worker channel is `app.mail_outbox` (poly_govern definers). No pg-boss in the tree | grep `pg-boss`: no hit outside ARCH |
| Connection list / state for the UI | **none**. No GET route, no page. `custodial-accounts` page reads no connection | `apps/web/src/routes/custodial-accounts/` |
| `entity_import_settings` | **missing**. Named only by the matrix row `import-schedule` (inactive: its table does not exist) | `permission-matrix.json:379` |
| Sync floors | ARCH §7.7 names `SYNC_FLOOR_AGGREGATOR_SECONDS` (2 h) and `SYNC_FLOOR_BROKER_SECONDS` (1 h); **not in config** (`packages/config` has neither) | grep: no hit |
| Unlink / relink functions | **missing**; matrix rows `unlink-connection`, `relink-token` inactive by `requires` | `permission-matrix.json:235, 250` |
| Audit kinds | `connection.linked` (INSERT trigger), `provider_account.mapped` | 0038 §7 |
| Design | `custodial-accounts.html` provider-item modal (discovered accounts, mapping select with "+ Create new", Refresh token, Unlink with the 24 h lag note); `settings.html` "Batch import schedule" card: **per account**, options Daily 6am / Hourly / Manual only | `docs/DESIGN/styled-screens/` |

## 2. What each criterion still needs

| # | Criterion | Needs |
|---|---|---|
| 1 | Link from the UI; map each discovered account or leave it untracked | GET connections route (connections, accounts, state, last batch); link route widened to persona ids from the registry; `linkFake(tx, scope, recipient, provider)` inserting that adapter's accounts and sealing with that provider; `provider_connection_no_credential_check` widened; dialog (discover → map/untrack → save, reusing the PATCH). "+ Create new" custodial account in the dialog is a design call (route exists under `custodial-accounts/`) |
| 2 | Unlink: grant revoked first, worker revokes at the provider, then the connection's end state | `app.unlink_connection` (own/any, step-up, revokes the grant's poll right, queues the revoke); a request channel web→worker; a worker revoke job; an end-state definer; columns for state; unlink route; confirm dialog; matrix row active with an `ownSql` probe. **Conflict with the order**: `enter_job` refuses a revoked grant, so the revoke job cannot enter through `enter_job` on that grant; and `job_targets` drops a connection whose linker lost standing, which is exactly when an owner must still be able to revoke. The ruling has to give the revoke job its own entry (see §5, Q1) |
| 3 | Sync now: one poll, one connection, shows its batch result | the same request channel (kind `sync`); a definer that queues it (manager+, rate check in the database); the worker drains requests on a short tick; route; button + result state from the GET's last batch |
| 4 | Schedule per entity; the worker follows it | `entity_import_settings` table, policies, audit, write_seq triggers, export list entry; `job_schedule` (or the worker) filters on due; the floor config values; route; settings card |
| 5 | Viewer sees connections and state, no controls | GET route readable by viewer (no sealed column, no linker id); page hides controls by role; db refuses anyway |
| 6 | Designed first | ux-194 |
| carried | `created_xid` (POLY-64 review) | `ALTER TABLE provider_connection ADD created_xid xid8 DEFAULT pg_current_xact_id()`, no INSERT grant for any login role; `mint_job_grant` checks it; `REVOKE SELECT` then column-level SELECT for `poly_authz` |
| carried | staging: persona 1 linked through the screen, one poll lands a month in For review | criterion 1 + the existing 30-day window; verification steps in the ruling |

## 3. Guards, pins and lists a build here touches

- **Permission matrix** (`packages/tenancy/permission-matrix.json`, `tests/db/matrix.test.ts`): `ACTIVE_AFTER_POLY_107` list and the "exactly the seventeen rows" test name; the pins `unresolved['unlink-connection']` and `['relink-token']`; `import-schedule` goes active when its table lands and then needs a probe; `unlink-connection` has an `own` cell, so its probe needs `ownSql`; the `fresh` set (`link-connection`, `export-books`) grows if unlink's probe carries `fresh`; `sync-now` is `db:false` today (a definer would change that); reverse coverage: any new table (settings, request queue) must be named by a row or `unlisted` with a cover test.
- **`tests/db` DB_AREAS** (`infra/ci/changes.mjs`, `tests/ci/db-areas.test.ts:33` tenancy list): every new `tests/db/*.test.ts` file is added there.
- **pgTAP**: `14_import.sql` (import catalog), `11_poly_app_grants.sql` (poly_app grants), `02_rls_catalog.sql` (forced RLS on every table), `07_identity_marker.sql` (marker kinds), `04_tenancy.sql`.
- **Column-grant pins**: `tests/db/import-grants.test.ts`, `tests/db/helpers/grants.ts` (poly_authz's table SELECT becomes column-level).
- **Job-entry pins**: `tests/db/import-enter-job.test.ts` (K2 list, texts), `import-poll.test.ts`, `import-policies.test.ts`, `import-tables.test.ts`, `import-link*.test.ts`, `import-fault-500.test.ts`, `per-entity-lock.test.ts` (`job_targets` body).
- **`packages/db/sql/definers.json`**: every new definer with owner and EXECUTE list.
- **`infra/postgres/gate-check.sql`**: the definer/owner/grantee list (:54–55), `app_execute` (:111, poly_app's definers), the trigger list (:275–308).
- **Drill trigger list**: `infra/backup/restore-lib.sh` (:284ff) and `tests/db/drill-trigger-list.test.ts`: any new ENABLE ALWAYS trigger on an import table or the settings table.
- **Export lists** (`packages/ledger/export/lists.json`, `tests/db/export-lists.test.ts`): new columns on `provider_connection` (`created_xid`, state columns) and any new table (settings, request queue) must be exported or excluded with a reason; new tables need the three `_95_write_seq_*` triggers (`export-write-seq.test.ts`).
- **layers.json**: `packages/db/src/schedule.ts` confined to `import-poll.ts` (:31); reserved literals `job_schedule`, `mint_job_grant` (:39–40). A new worker definer (request drain, revoke) gets the same confinement and a reserved literal, with fixtures under `tests/layers/fixtures/36-reserved-literal/`.
- **API registry / OpenAPI**: `apps/web/src/lib/api/registry.ts`, `openapi-contract.test.ts`; `rate-limit.ts` `LimitedAction` union (`unlink`, `sync`, `schedule`).
- **Audit kinds**: new `connection.unlinked` (and the revoke outcome), `import_schedule.changed`; wherever audit kinds are listed for the audit page.
- **Worker job table**: `apps/worker/src/jobs/index.ts`, `jobs.test.ts` (job names and intervals).
- **Seam types**: `packages/import/tests/types/seam.ts` (the `linkFake` signature).

## 4. Size

Measured against POLY-110 (one 514-line migration, three definers, two routes, one page).

- **Migration**: one (0045), about 1.3× 0044: `provider_connection` columns (`created_xid`, state) and CHECK widen; `job_grant` key; `entity_import_settings`; a request table; definers `unlink_connection`, `request_sync`, the worker's request read and the unlink finish; `mint_job_grant`, `job_schedule`, `enter_job`/`job_targets` replaced; audit and write_seq triggers.
- **Code**: `link.ts` (provider argument), a worker request job, schedule-aware poll; routes: GET connections, link (widened), unlink, sync, schedule GET/PUT (4 new handlers); pages: connections list with the connect, unlink and sync dialogs, the settings schedule card.
- **Estimate**: about 2× a POLY-110 build (unmeasured), over the 1.5× line.

**Separable**: (A) link UI + persona widening + `created_xid` + viewer view; (B) unlink (state columns, grant key, revoke job, matrix row); (C) Sync now + schedule (settings table, floors, due filter, request kind `sync`). B and C share the request channel; whichever ships first builds it.

**Proposed cut**: ship A + B now (criteria 1, 2, 5, 6, the staging check, the carried items); move C (criteria 3 and 4) to a follow-up issue. Reason: A and B change one table and one grant path and must be reviewed together; C is a different table, a config seam and the worker's cadence, with no security boundary of its own beyond the floor. The poll keeps its hourly fixed interval until C lands, which is what staging needs.

## 5. Questions for the ruling (decided there, listed so seceng and ux see them)

- **Q1 Revoke job entry.** Either (a) a new job `connection_revoke`: unlink narrows the grant's `jobs` to `{connection_revoke}` (polling stops at once), `enter_job`'s K2 list and `job_targets` gain it with the unlinking user as principal; or (b) two `poly_authz` definers for `poly_worker` outside the marker, like the mail outbox: one lists connections in state `unlinking` with their sealed credential, one records the outcome and clears the sealed columns. (a) keeps the hash check before any credential is read; (b) is less surface. Leaning (a).
- **Q2 End state.** Tombstone in place (`state` `unlinking` → `unlinked`, sealed columns cleared, `job_grant` row deleted) versus re-pointing rows. Re-pointing touches frozen posted raw rows; leaning tombstone.
- **Q3 DESIGN disagrees with ARCH** on the schedule: per account with an Hourly option, versus per entity with a 2 h aggregator floor. ux-194 should design per entity, no option under the floor.
