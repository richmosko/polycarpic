---
kind: ruling
issue: POLY-204
sub-issue: POLY-204e
author: architect
base: db3649a37
---
# POLY-204 ruling (architect)

Read at db3649a37: `inventory.md`, `test-plan.md`, 0037/0038/0046/0064, `import-poll.ts`, `schedule.ts` (db and worker), `rate-limit.ts`, the unlink route, `list.ts`, `adapters.ts`, `log.schema.json`, the drawn `connections.html`/`settings.html`. Nothing run; every claim not cited to a file is tagged *(unmeasured)*. The lead's decisions (1–7, and 8–11 in §5) stand; none is unsound. The drawing is DESIGN 0.65.0 (325e16393). One addition to decision 2 (R3 below): the provider allowance bounds every run, the first import included, or a failing first import would call the provider every tick. ARCH §2.4, §3.1 and §7.7 carry the standing rules.

## 1. The seven choices (7)

| # | Choice (inventory §7) | Ruling |
|---|---|---|
| C1 | Sync's job identity | **Reuse `import_poll`** (lead 1). `job_targets`, `enter_job` (K2), `job_grant.jobs` unchanged; principal stays the linker. A sync request only makes a connection due. |
| C2 | Default storage | **No row = `6h`.** Table holds choices only; `COALESCE(s.schedule, '6h')` in the read. |
| C3 | First import under Off | **Due whatever the schedule** (lead 2), still inside the provider allowance (R3). |
| C4 | Web's read of open requests | **Column grant + policy** to `poly_app` (G5); no new definer. |
| C5 | Allowance's DB home | **IMMUTABLE function** `app.provider_sync_allowance(text)`; pin test against the TS registry. |
| C6 | Tick and log volume | **60 s tick**, runner unchanged (1 440 `job.run` lines/day, as `connection_revoke`). |
| C7 | Tracked default in fixtures | **Helper parameter `tracked = true`** where the test polls; `import-persona-link`'s post-link assertion flips (lead 6). |

## 2. Rules

- **R1 Sync request is answered by a batch, not a close.** A `sync` row is *pending* while no `import_batch` of its connection has `started_at >= requested_at`. The worker writes nothing to `connection_request`; no `finish_sync` definer. `done_at` stays NULL for `sync`. A later Sync now on a satisfied row re-stamps `requested_at`, `requested_by_user_id` (one row per connection for `sync`). A failed batch satisfies it (it spent a call).
- **R2 Who may ask.** Manager or owner of the entity, any connection of it (ARCH §2.4 has no own-link rule for Sync), seat not locked, `state = 'linked'`. No step-up (lead 5). Requester's later loss of role does not cancel the run: the run is the linker's, as a scheduled one (test S7 asserts this form). An open request on a connection that leaves `linked` is inert (job_targets excludes it; the page does not show it); test S6 asserts both the refusal at request and the inert row.
- **R3 Allowance bounds every run.** Declared per provider: `sync: { perDay, minGapSeconds }` on `LinkableProvider` in `packages/import/src/adapters.ts`, required by the type. Counts every batch of the connection, done or failed, scheduled or asked. Fake family (`fake`, `fake-*`): `perDay 24, minGapSeconds 600` *(unmeasured; no bank contacted)*. Unknown provider in the DB function: `(1, 86400)` (fails safe, never raises: an exception would empty the whole schedule read).
- **R4 Due is decided in the worker, from DB facts.** `job_schedule` returns the facts; pure `isDue` decides with the worker's `now`. `enter_job` keeps admitting `import_poll` on any linked connection (due is scheduling, not authority).
- **R5 Audit.** Sync now writes a log line `connection.sync_requested` `{ outcome, entity_id }` in web, no `audit_event` (the batch row is the durable record). A schedule change writes `audit_event` kind `import_schedule.changed`, payload `{ schedule, previous }` (previous `null` on first write), by trigger.
- **R6 Off** stops scheduled runs only; Sync now and a pending first import still run. The Settings copy must say both (designer-204).

## 3. Seam

**Constants and pure functions**
- `apps/worker/src/jobs/import-poll.ts`: `IMPORT_POLL_EVERY_MS = 60_000` (name kept); `WINDOW_DAYS` unchanged.
- `packages/import/src/schedule.ts` (new, shared by web and worker): `IMPORT_SCHEDULES = ['6h', '12h', 'daily', 'off'] as const`, `type ImportSchedule`, `DEFAULT_IMPORT_SCHEDULE = '6h'`, `SYNC_RESERVE_PER_DAY = 4` (the most runs a schedule makes a day; the test pins the literal 4), `SCHEDULE_SECONDS = { '6h': 21600, '12h': 43200, daily: 86400 }`, `readImportSchedule(tx, entityId)`, `writeImportSchedule(tx, entityId, schedule)`.
- `packages/import/src/adapters.ts`: `interface SyncAllowance { perDay: number; minGapSeconds: number }`, `providerSyncAllowance(id): SyncAllowance`.
- `apps/worker/src/jobs/import-due.ts`: `isDue(setting: DueSetting, lastRunAt: Date | null, now: Date): boolean`, `DueSetting = { schedule; syncRequested; firstImportPending; allowanceRunAt: Date | null; reserveRunAt: Date | null; allowance: SyncAllowance }`. Order: (1) `lastRunAt` and `now - lastRunAt < minGap` → false; (2) `allowanceRunAt` and `now - allowanceRunAt < 24 h` → false; (3) `(syncRequested || firstImportPending)` and not reserve-spent → true, where reserve-spent = `allowance.perDay <= SYNC_RESERVE_PER_DAY` or (`reserveRunAt` and `now - reserveRunAt < 24 h`) (SC5); (4) `off` → false; (5) `lastRunAt === null` → true; (6) `now - lastRunAt >= SCHEDULE_SECONDS` → true (equal is due).
- `packages/import/src/list.ts`: `RETRY_UNLINK_AFTER_MS = 120_000`; `unlink-reread.ts`'s `REREAD_FOR_MS` is set from it; the test checks both against the literal `120_000`.

**Migration 0065** (one file)
- `public.entity_import_settings (entity_id uuid PK, FK entity, schedule text NOT NULL CHECK (schedule IN ('6h','12h','daily','off')), updated_at timestamptz NOT NULL DEFAULT now())`, RLS forced. Joins every list `provider_category_map` is on (policies, purge policies, write_seq, export list, permission-matrix probe, truncate guard): grep that table, copy each membership.
- `app.provider_sync_allowance(text) RETURNS TABLE (per_day int, min_gap_seconds int)` IMMUTABLE, owned by poly_authz, EXECUTE revoked from PUBLIC, granted to no one.
- `app.job_schedule(text)`: DROP and CREATE (return type changes), call text `SELECT * FROM app.job_schedule($1)` unchanged, adds `schedule text, last_run_at timestamptz, allowance_run_at timestamptz, reserve_run_at timestamptz, sync_requested boolean, first_import_pending boolean` (NULL/false for `connection_revoke`). `allowance_run_at` = `started_at` of the `per_day`-th latest batch; `reserve_run_at` = `started_at` of the `(per_day − 4)`-th latest batch, NULL when `per_day <= 4` (the worker's `perDay <= SYNC_RESERVE_PER_DAY` test covers that case, never the NULL). `first_import_pending` = any `tracked` account of the connection with `first_import_from IS NOT NULL`.
- `app.request_sync(uuid, uuid) RETURNS TABLE (outcome text, at timestamptz)`, poly_authz, VOLATILE. Checks in order: session marker (42501 `no user in context`); `FOR UPDATE` on the connection; not found / not manager+ / seat locked / `state <> 'linked'` → P0001 `not_found`; `link_health <> 'ok'` → P0001 `link_unhealthy`; pending row → `('open', requested_at)`, no write; Sync now's share spent → `('provider_limit', retry_at)`: spent when `per_day <= 4` (`retry_at` NULL: never free), or a batch started within `min_gap` (`last + min_gap`), or `per_day − 4` batches in the trailing 24 h (`reserve_run_at + 24 h`); `retry_at` is the greatest that applies (SC5); else insert or re-stamp → `('queued', now())`.
- Index `import_batch (connection_id, started_at DESC)`. `provider_account.tracked SET DEFAULT false`, no UPDATE.

**Grants (counted, 7).** G1 poly_authz SELECT (entity_id, connection_id, started_at) on `import_batch` + policy; G2 poly_authz SELECT (entity_id, connection_id, tracked, first_import_from) on `provider_account` + policy; G3 poly_authz SELECT on `entity_import_settings` + policy; G4 poly_app SELECT/INSERT/UPDATE on `entity_import_settings`, SELECT policy `has_role(entity_id, 'viewer')`, INSERT/UPDATE policies `has_role(entity_id, 'manager')` (D11); G5 poly_app SELECT (entity_id, connection_id, kind, requested_at, done_at) on `connection_request`, policy `has_role(entity_id, 'viewer')`, never `requested_by_user_id`; G6 EXECUTE `request_sync` to poly_app; G7 EXECUTE `job_schedule` to poly_worker re-granted after the DROP. G1–G3 are definer-owner reads, unavoidable for the due facts; no job, grant list or K2 change.

**Routes** (order: limit, then standing, then body)
- `POST /api/v1/entities/{id}/connections/{cid}/sync`, `LimitedAction 'sync'` (default 10/30 per minute). 202 `{ id, state: 'queued', requestedAt }` for `queued` and `open`; 404 `not_found`; 409 `link_unhealthy`; 429 `too_many` (route); **429 `{ code: 'provider_limit', retryAt }`** (ISO-8601 UTC, via `reply`, not `HttpError`).
- `GET /api/v1/entities/{id}/import-schedule` → 200 `{ schedule, isDefault }` to any member, viewers included (D11); 404 `not_found` to a non-member or unknown entity.
- `PUT` same path, `LimitedAction 'schedule'` (10/30), strict body `{ schedule }` → 200 `{ schedule }`; 404 `not_found` below manager (checked before the body); 400 `invalid`; 429 `too_many`. No step-up.
- Retry unlink reuses `DELETE …/connections/{cid}` unchanged: same limit, same step-up (403 `step_up_required`), same who-rule (D8).

**Page data.** `ConnectionView` gains `canSync` (manager+, linked, health ok), `syncRequestedAt: string | null` (pending only, linked only), `syncFreeAt: string | null` (the drawn "available again at": the same `retry_at` rule, at `perDay − SYNC_RESERVE_PER_DAY`, computed in `list.ts` from the connection's batches and `providerSyncAllowance`, null when free; display only, the definer decides), `canRetryUnlink` (`state = 'unlinking'` and revoke `requested_at <= now() - 120 s` and the `can_unlink` who-rule: owner, or the manager who linked it). `running` is dropped (never true, inventory §1). Connections and Settings loads carry `importSchedule: { schedule, isDefault }` for every member, viewers included, and `canSchedule` (true for manager+ only; D11). The page re-reads every `REREAD_EVERY_MS` while `syncRequestedAt` is set, up to `REREAD_FOR_MS`.

**Other.** Web start-up line: event `credential_public_key.state`, fields `{ state, key_id }`; `recipientLogLine` becomes `recipientLogFields`. e2e Sync now only enqueues; the fixture writes the batch. "Refresh from bank": a later `refresh` key beside `sync` and a `refresh` kind; nothing built (lead 7).

## 4. Guards

A failing provider costs at most `perDay` calls per connection per 24 h and one per `minGapSeconds`, whatever triggers the run, and the attempt log (SC6) holds that when no batch can be recorded. Sync now and first imports together stop at `perDay − 4`, so the schedule keeps its 4 (SC5).

## 5. Lead's decisions 8–10 (after the drawing)

- **D8 Retry unlink** (the drawn name; field `canRetryUnlink`, constant `RETRY_UNLINK_AFTER_MS`) is offered to whoever may unlink: an owner, or the manager who linked it. It is the unlink call itself, so it takes the same step-up. qa's U1 tests the manager-who-linked as true, a manager who did not link and a viewer as false.
- **D9 `stale` under Off.** The `link_health = 'stale'` card copy (`copy.ts`, "No new data from …") is not shown when the entity's schedule is `off`; the card shows the Off wording instead. Display only: `importSchedule` is already in the page data. Nothing writes `stale` today (no writer in migrations, worker or import), so the test seeds the row directly.
- **D10** First import under Off runs (C3, R6); `#map-saved-off` is unused and leaves the drawing. No seam change.
- **D11 Viewers read the schedule** (amends lead 5 for the schedule only; sync routes unchanged). Any member reads the value: GET answers 200, the page data carries `importSchedule`, so a viewer sees why nothing arrives under Off. Changing it stays manager+: a viewer's PUT is 404 `not_found` before the body, and a direct write as poly_app under a viewer's session is refused by the INSERT/UPDATE policies (42501 on INSERT, 0 rows on UPDATE). No grant beyond the 7: G4 already holds SELECT; only its SELECT policy widens to viewer. qa's V3 flips to 200 for the viewer GET; V4 and V6 stand.

## 6. Security conditions SC5 and SC6 (seceng, cc069227e; all 12 accepted by the lead)

SC1–SC4 and SC7–SC12 are build and test conditions and change no seam; the build follows `security-conditions.md` as written (SC9's log fields `{ outcome, user_id, entity_id, connection_id }` and outcome mapping replace R5's field list; SC11's `canAskAgain` is `canRetryUnlink`, D8).

- **SC5, sound, ruled with one widening.** The reserve is `SYNC_RESERVE_PER_DAY = 4`. It bounds every user-caused run, not only Sync now: a pending first import is also user-caused (a manager can map and unmap to cause one), so `isDue` step (3) stops both at `perDay − 4`; scheduled runs stop at `perDay` (step 2). A declared provider must have `perDay >= SYNC_RESERVE_PER_DAY + 1` (the pin test asserts it for every `LINKABLE_PROVIDERS` id); fake family 24 leaves Sync now 20. Unknown provider `(1, 86400)`: Sync now is always 429 `provider_limit` with `retryAt: null`, and a first import waits for the schedule. Test: SC5's row, plus `isDue` with first import pending at `perDay − 4` batches → false.
- **SC6, sound, ruled as the first of its two forms.** Committing the batch before the provider call changes the ingest transaction (POLY-64's one-transaction batch) for one failure case; the attempt log does not. `apps/worker/src/jobs/import-attempts.ts`: `createAttemptLog()` → `{ record(connectionId, at), latest(connectionId, n): Date | null }`, keeping each connection's last `perDay` attempt times in memory. `importPoll(log, now, attempts = jobAttempts)` records an attempt **before** `pollOne`, whatever follows, and passes to `isDue`: `lastRunAt = max(db last_run_at, latest(cid, 1))`, `allowanceRunAt = max(db, latest(cid, perDay))`, `reserveRunAt = max(db, latest(cid, perDay − 4))`. The DB stays the source (qa's P6 holds: a fresh worker reads it); the log is a floor only. Limit: a worker restart empties it, so each restart can add up to `perDay` unrecorded calls *(unmeasured; restarts are deploys)*. Test: SC6's row (adapter and `recordFailedBatch` both throw; `importPoll` at `now` and `now + 60 s` with one attempt log calls the adapter once).
