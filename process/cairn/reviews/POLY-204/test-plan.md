# POLY-204 test plan (qa-engineer, stage 1)

Scope items are the lead's 2026-12-18 comment in `process/cairn/issues/POLY-204.md`. Names marked *(proposed)* are my asks of the
seam (section 2); the ruling may rename them, and the tests follow the ruling. backend-204's `inventory.md` was not pushed when this
was written; where the two differ, the inventory's reading of the code wins and I revise here.

**Reconciled with `ruling.md` (a7ce38417) and the lead's decisions; these override the rows below.** S2: a second Sync now on a
pending row answers 202 with no write (`outcome 'open'`); S4/S6/S7: the worker writes nothing to `connection_request` (R1: a batch with
`started_at >= requested_at` satisfies the row), a requester's later loss of role does not cancel the run, and a row on a connection that
left `linked` is inert; S3/V2: any manager or owner of the entity may ask (no own-link rule); V1: 404 `not_found`, 409 `link_unhealthy`,
429 `provider_limit` with `retryAt`; P1–P3: `entity_import_settings.schedule` text in (`6h`,`12h`,`daily`,`off`), no row = `6h`; P4:
`isDue(setting, lastRunAt, now)` in `apps/worker/src/jobs/import-due.ts` with the ruled six-step order; P7: tick `IMPORT_POLL_EVERY_MS = 60_000`;
U1/U3: Retry unlink for an owner **or the manager who linked**, with unlink's second-step check, window `ASK_AGAIN_AFTER_MS = 120_000`;
K1: `recipientLogFields` → `credential_public_key.state` `{ state, key_id }`; R4: order is limit, standing, body; R3: the provider limit
is enforced in `app.request_sync` and `isDue`. Since ruling §5–§6 (7830c38a4) and `security-conditions.md`: viewers **read** the schedule (D11: GET 200, V3 flipped); Sync now and first
imports stop at `perDay − SYNC_RESERVE_PER_DAY` (20 for the fake family), an unknown provider is 429 `provider_limit` with `retryAt: null` (SC5);
the worker keeps an attempt log (`import-attempts.ts`, SC6); SC1–SC12 each have a named test in the files below. Composite proof for T2/SC10: the
link leaves every account untracked (`import-link-post`) and an all-untracked connection imports nothing (`import-schedule-due`). D9 (`stale`
hidden under Off) is a frontend unit test against `copy.ts` once frontend-204 names the function.

Every refusal test asserts the status or SQLSTATE **and** the code or message text, beside a positive case the same guard admits.
Every row below names the planted fault that must turn it red; a test that stays green on its plant is rewritten before the tests-red gate.

## 1. Tests per scope item

### (1) Sync now runs one poll for one connection and shows its batch result

| # | Layer | File | Test | Planted fault (must go red) |
|---|---|---|---|---|
| S1 | tests/db | `tests/db/import-sync-request.test.ts` (new) | `POST …/connections/{cid}/sync` as a manager who linked: 202 `{ id, state: 'queued' }`, exactly one open `app.connection_request` row `kind='sync'` with `requested_by_user_id` = caller | the route returns 202 without the INSERT |
| S2 | tests/db | same | a second Sync now while one is open: same single open row (the `connection_request_open_key` partial unique index), `requested_at` refreshed, 202 again — never 500 on 23505 | drop `ON CONFLICT … DO UPDATE` from the definer |
| S3 | tests/db | same | owner of the entity on a connection another manager linked: admitted (202) | definer checks `v_linker = v_user` for owners too |
| S4 | tests/db | `tests/db/import-sync-run.test.ts` (new) | worker side: with one open sync request, `importPoll(log, now)` at a `now` when the schedule is **not** due polls that connection only, writes one `import_batch`, marks the request `done_at`; a second connection on the same entity (not requested, not due) gets no batch | the due filter ignores open sync requests; or the sync run polls every connection of the entity |
| S5 | tests/db | same | the sync run reads the same range a scheduled run would (30-day window; first run of a newly mapped feed reads from its feed start, POLY-253) | sync run passes a fixed range |
| S6 | tests/db | same | a sync request on an `unlinking`/`unlinked` connection or `link_health <> 'ok'` is not run and is closed (or refused at request time — whichever the ruling picks; the test asserts the ruled form) | job_targets' sync branch omits the state filter |
| S7 | tests/db | same | a sync request whose requester has since lost manager/owner, or whose seat is locked, does not run (mirrors `job_targets('connection_revoke')`) | sync branch drops the membership/seat_locked join |
| S8 | unit | `apps/web/src/lib/connections/types.test.ts` + `copy.test.ts` | the connection card's state maps `syncRequested`/`running`/`lastBatch` to the drawn copy (queued, running, "Imported N, M for review", failed) | a state maps to the wrong string |
| S9 | browser | `apps/web/tests/e2e/connections-sync-cases.ts` imported by `connections.spec.ts` | a manager presses Sync now: the button disables, the card shows the queued copy; after the fixture marks a batch done (DB write, no worker in e2e), a reload shows the batch result | the button stays enabled; the card ignores `lastBatch` |
| S10 | tests/db | `import-sync-request.test.ts` | audit: one `connection.sync_requested` log line / audit row per request, with no credential or grant bytes (the ruling says which; the test asserts its exact key set) | the event is logged with the grant or not at all |

### (2) Import schedule per entity in Settings; worker follows it

| # | Layer | File | Test | Planted fault |
|---|---|---|---|---|
| P1 | tests/db | `tests/db/import-schedule-settings.test.ts` (new) | `entity_import_settings` catalog: columns, CHECK on the interval set (`6h`,`12h`,`daily`,`off` or the ruled spelling), default 6h for an entity with no row, RLS forced, grants (poly_app SELECT/UPDATE by role; worker SELECT only via definer) | CHECK admits `2h`; default is 1h; RLS not forced |
| P2 | tests/db | same | `PUT /api/v1/entities/{id}/import-schedule` *(proposed)*: manager sets `12h` → 200 and row changes; `2h`, `hourly`, `""`, extra key → 400 `invalid`, row unchanged | the zod schema admits `2h` (the passed-over option) |
| P3 | tests/db | same | the floor in the database, not just the route: a direct UPDATE as poly_app to an interval below 6h is refused with the CHECK's 23514 and constraint name | the floor lives only in zod |
| P4 | unit | `apps/worker/src/jobs/import-due.test.ts` (new) | pure `isDue(interval, lastRunAt, now)` *(proposed)*: table — never run → due; 6h: 5h59m not due, 6h00m due; 12h; daily; `off` never due even if never run | off-by-one at the boundary (`>` vs `>=`); `off` treated as due on first run |
| P5 | tests/db | `tests/db/import-schedule-due.test.ts` (new) | `importPoll(log, now)` with three entities (6h last ran 7h ago, 12h last ran 7h ago, off): only the first is polled; advancing `now` by 6h polls the second; `off` never | the worker ignores the per-entity interval (polls all linked); `off` still polls |
| P6 | tests/db | same | `lastRunAt` comes from the database (the last batch or a schedule column), not worker memory: a fresh worker process at `now` does not re-poll an entity run 1h ago | due state kept in a module variable |
| P7 | unit | `apps/worker/src/jobs/jobs.test.ts` | the job table: `import_poll` tick interval is the ruled tick (e.g. 15 min) and is **no longer** `3_600_000`; the tick is not the schedule | the job keeps `IMPORT_POLL_EVERY_MS = 3_600_000` |
| P8 | browser | `apps/web/tests/e2e/settings-import-schedule.spec.ts` (new, own entity + own user) | Settings shows one control per entity the user manages, the four options in the drawn order with Every 6 hours selected by default; choosing Daily saves and survives reload; Connections shows the one-line summary and its link to Settings | option list includes Every 2 hours; summary hard-coded |

### (3) A viewer sees neither control

| # | Layer | File | Test | Planted fault |
|---|---|---|---|---|
| V1 | tests/db | `import-sync-request.test.ts` | viewer `POST …/sync`: **404 `not_found`** (one answer for viewer, stranger, locked seat, unknown, unlinked — the unlink route's rule), no request row; beside S1's 202 | definer checks membership, not role |
| V2 | tests/db | same | a manager who did **not** link and is not owner: the ruled answer (404 if it follows unlink's rule) | definer admits any manager |
| V3 | tests/db | `import-schedule-settings.test.ts` | viewer `PUT …/import-schedule`: 404 `not_found` (or the ruled 403), row unchanged; viewer GET either 404 or a read-only shape the ruling names | route checks only session |
| V4 | tests/db | same | direct UPDATE of `entity_import_settings` as poly_app under a viewer's session: 0 rows (RLS) or 42501 with message — asserted exactly | policy USING admits viewer |
| V5 | browser | `connections.spec.ts` (viewer describe, existing user) | viewer sees no Sync now button and no schedule link-with-edit (`toHaveCount(0)`), **and** the same page as manager shows both (positive in the same file) | the card draws Sync now unconditionally |
| V6 | browser | `settings-import-schedule.spec.ts` | viewer on Settings: no schedule control for an entity where they are viewer; the entity they manage still shows one | control rendered per membership, not per role |
| V7 | unit | `page.server.test.ts` / ssr test | `canSync` / `canSchedule` false for viewer in the load's output (so the page cannot draw them from data) | load sends `canSync: true` for viewers |

### (4) Accounts not tracked until the user chooses

| # | Layer | File | Test | Planted fault |
|---|---|---|---|---|
| T1 | tests/db | `tests/db/import-tables.test.ts` | catalog: `provider_account.tracked` column default is `false` (`pg_get_expr(adbin)` = `false`), NOT NULL kept | migration leaves DEFAULT true |
| T2 | tests/db | `tests/db/import-untracked-default.test.ts` (new) | the issue's acceptance: link (POST, persona 1), close without Save or Skip, run `ingest` — zero `raw_transaction`, the batch records zero accounts read; then map one account through PATCH → next ingest imports only that one | linkFake names `tracked = true` in its INSERT; ingest drops `AND tracked` |
| T3 | tests/db | same | existing rows keep their value: the migration's up on a database with a `tracked = true` row leaves it true (ALTER DEFAULT only, no UPDATE) | migration adds `UPDATE … SET tracked = false` |
| T4 | tests/db | `import-link-post.test.ts` | POST body now shows `tracked: false` for every discovered account (line ~102 flips) | — (existing pin; see §3) |
| T5 | unit | `packages/db` drizzle schema freshness (`tests/ci/generated-freshness.test.ts` / migrations-check) | schema `default(false)` matches the migration | schema left at `default(true)` |
| T6 | browser | `connect-save-cases.ts` | a dialog closed with Escape after link: the card shows every account Not tracked | the dialog's close sends nothing and the default is still true |

### (5) Ask-again on a stuck unlink

| # | Layer | File | Test | Planted fault |
|---|---|---|---|---|
| U1 | unit | `apps/web/src/lib/connections/types.test.ts` | `canAskAgain` *(proposed)* true only for: owner **and** state `unlinking` **and** `requestedAt` older than the re-read window; false for manager-who-linked, viewer, a fresh unlinking, linked | the predicate omits the age or the role |
| U2 | tests/db | `tests/db/connections-unlink-route.test.ts` | owner DELETE on an `unlinking` connection whose requester lost their role: 202, `requested_by_user_id` becomes the owner, one `connection_request_50_audit` row; then `job_targets('connection_revoke')` returns it | — (existing API path; pin it) |
| U3 | browser | `connections.spec.ts` | owner sees the drawn ask-again control on the stuck card (aged fixture), presses it, card stays Unlinking; viewer and a fresh unlinking show none | control on fresh unlinking; viewer sees it |

### (6) Web's key-state start-up line

| # | Layer | File | Test | Planted fault |
|---|---|---|---|---|
| K1 | unit | `apps/web/src/lib/server/recipient.test.ts` | `recipientLogLine` returns `{ event: 'credential_key.state' *(proposed)*, fields: { state, key_id? } }`; the event matches the logger's `EVENT` pattern (import it, do not copy it) | the event keeps spaces/colons |
| K2 | unit | `apps/web/src/main-startup.test.ts` (new) or `tests/log/canary.test.ts` | drive the logger with a captured stream: the start-up line is written with that event, `state: 'ok'`, `key_id: 'k1'`, and **no** `log.invalid_event` / `dropped` | main.ts still passes the old string to `log.info` |
| K3 | unit | same | state `missing`/`invalid` lines carry no key bytes (redact check) | line includes the file's contents |

## 2. Seam needed before the build (please publish in the ruling)

1. **Sync request**: route `POST /api/v1/entities/{id}/connections/{cid}/sync` → 202 body shape; refusals: 429 `too_many`, 403 `step_up_required` (if Sync now needs a step-up — ruling to say; my default reading is **no** step-up, it is a read), 404 `not_found`. Definer name and exact call text (e.g. `SELECT app.request_sync($1, $2)`), its SQLSTATE/message for each refusal.
2. **Rate limit**: `LimitedAction` value (`'sync'`) and its per-account / per-address numbers in `rate-limit.ts`, plus the **per-provider** limit the comment requires (where it is declared — `adapters.ts`? — and how it answers: 429 `too_many` or a distinct `provider_limit` code). Two distinct codes are preferred, so a test can tell which guard fired.
3. **Schedule**: table name/columns, interval spelling, default, route `GET/PUT /api/v1/entities/{id}/import-schedule`, body schema, refusal codes.
4. **Clock / due seam**: a pure exported `isDue(setting, lastRunAt, now)` in the worker, and `importPoll(log, now)` (already takes `now`) passing `now` into the due read, so `app.job_schedule('import_poll')` either takes `now` as an argument or returns `last_run_at` + `interval` for the worker to filter. Tests never wait; they pass `now`. `lastRunAt` must come from the database.
5. **Job tick**: the new `import_poll` `everyMs` value (exported constant) so `jobs.test.ts` pins it.
6. **Ask-again**: the re-read window constant (exported, e.g. `UNLINK_REREAD_MS`), the predicate name, and whether ask-again reuses `DELETE …/connections/{cid}` (my assumption) or a new route.
7. **Key-state event** name and field names.
8. **Page data**: `canSync`, `canSchedule`, `canAskAgain`, `syncRequestedAt` in `ConnectionView` (`types.ts`) and the Settings load, so viewer tests assert data as well as pixels.
9. **e2e**: whether Sync now in e2e enqueues only (no worker runs in e2e; the fixture writes the batch), so browser tests do not race a worker.

## 3. Existing tests that will go red

### When `provider_account.tracked` defaults to false

Pins of the default or of `tracked: true` after link:
- `tests/db/import-link-post.test.ts` (~l.102: `toMatchObject({ tracked: true, … })` after POST)
- `tests/db/import-link.test.ts` (~l.48: body `tracked: true` on a seeded account)
- `tests/db/feed-map.test.ts` (l.66 "the fixture starts tracked" and l.292 neighbours; Addendum 5 unmap-of-tracked case)
- `tests/db/import-tables.test.ts` (column list; add T1 here)
- `apps/web/tests/e2e/connect-save-fixtures.ts` (comments at l.37/39/84 say "tracked and not mapped" on raw INSERTs that omit `tracked`) and the cases in `connect-save-cases.ts` / `connections.spec.ts` that read Tracked on those cards

Raw INSERTs that omit `tracked` and then ingest or post (each needs `tracked` named, `true`, in the fixture):
- `tests/db/helpers/import.ts` `seedAccount` — used by `import-poll`, `chart-provider-ingest`, `import-first-range`, `import-couple-staging`, `per-entity-lock`, `import-unlink-finish`, `credential-keys`, `identity-marker` and the combine/correct-import families
- `tests/db/helpers/posting.ts` (l.66, documented "A tracked provider account")
- `tests/db/helpers/export.ts` (l.155)
- `tests/db/helpers/locked.ts` (l.142)
- `tests/db/per-entity-lock.test.ts` (l.66), `tests/db/posting-migration.test.ts` (l.27), `tests/db/chart-provider-category.test.ts` (l.21), `tests/db/export-write-seq.test.ts` (l.102), `tests/db/feed-backfill.test.ts` (l.71, its `tracked === false` branch reverses)
- e2e fixtures: `review-fixtures.ts`, `linked-fixtures.ts`, `correct-fixtures.ts`, `combine-fixtures.ts`, `ungroup-fixtures.ts`, `dashboard-rows-fixtures.ts`, `chart-fixtures.ts`, `search-fixtures.ts`, `connections-fixtures.ts` — most write raw rows directly, so they go red only where a page filters on `tracked` (Connections cards, map rows); the battery decides
- Tests that link through the real POST and then ingest (accounts come from `linkFake`): any in `import-poll`, `import-persona-link`, `connect-provider-fields`, `import-couple-staging` that count imported rows without a PATCH first

I cannot tell red from green for the "battery decides" groups by reading; the full tests/db and e2e runs after the migration lands are the list, and I report it by file.

### When the hourly interval becomes a schedule
- `apps/worker/src/jobs/jobs.test.ts` (l.90: `'import_poll': 3_600_000`)
- `apps/worker/src/jobs/import-poll.test.ts` (l.5 header, l.82 `everyMs` toBe `3_600_000`)
- `tests/db/import-poll.test.ts` (l.164 `importPoll(log)` with no `now`: polls every linked target; red once a due filter skips entities with a recent batch from an earlier test in the same file)
- `tests/db/per-entity-lock.test.ts` (l.503 `importPoll(log)`, same reason)
- any catalog test that pins `app.job_schedule` / `app.job_targets` bodies or signatures (grep `job_targets` in `import-enter-job`, `identity-marker`, `wrappers`) — red on a signature change

### Ask-again
- `apps/web/tests/e2e/connections.spec.ts` l.17–23 (stuck card has **no** button): red for an owner if the fixture's stuck row is older than the window. Keep it green by a fresh stuck row for that test; U3 uses its own aged row.

## 4. Suites before the PR, and time

A migration is coming, so (memory: new-migration-runs-whole-db-battery): **every** `tests/db` file, after `pnpm --filter web build` so no suite counts as skipped on a missing build (count skips per file from the JSON report). Plus `apps/worker` and `apps/web` unit, and the **whole** chromium e2e suite (fixtures and a shared user change: `connections.spec`, `serve.ts`) and the `rate-limit` project. Each needs the container slot from the lead, one at a time.

CI caps and the last measured CI time (POLY-253 run, 2026-12-18): `db` 3 shards 6.5–7.8 min of a **15 min** cap; `e2e` chromium shards 6.6–8.2 min of **15 min**; `rate-limit` 3.2 min; `unit` 2 min of 15. Local estimate *(unmeasured)*: tests/db whole ≈ 20–25 min serial, e2e ≈ 10–12 min, unit ≈ 3 min, build ≈ 2 min — about 40 min of slot time. New files add to db shard time; I report the delta against the 15 min cap at the gate (an e2e shard at 8.2 min is 55%, not near the 20% line).

## 5. Rate-limit and viewer refusals, red for their own reason

- **R1 rate limit (route)** — unit, `apps/web/src/lib/server/rate-limit.test.ts`: with `createRateLimiter(fakeNow)`, the `sync` action admits N and refuses N+1 in one window, per account and per address, and a new window admits again. Red if `'sync'` is not in `LimitedAction` (type error turns the file red at the tests-red gate — that is the right reason) or its number differs from the ruling's.
- **R2 rate limit (route, real DB)** — tests/db `import-sync-request.test.ts`: N+1 POSTs by one user, each on a **different** connection so the open-request index cannot be the reason; the last is **429 `{"code":"too_many"}`** and writes no row, the Nth is 202. Own user and entity for this test (POLY-253 lesson 3). Red today with 404 (no route) — I will confirm the red is 404/405, then confirm after the build it is red on a plant that raises the limit.
- **R3 provider limit** — tests/db: the per-provider declared limit (seam 2) refuses Sync now with its own code once the provider's budget is spent by scheduled + manual runs, distinct from R2's code; positive: a different provider on the same entity is admitted. Plant: count only manual runs.
- **R4 order** — a viewer over the rate limit gets **429** before 404 (the unlink route's order: limit first). Asserted so the order is a ruling, not an accident.
- **V1/V3** above are the viewer refusals; each is red today because the route does not exist (404 from SvelteKit with an HTML body, not `{"code":"not_found"}` — the test asserts the JSON body, so it does not pass by accident on a missing route). This is the false-green trap for "viewer gets 404": I assert the content type and code, and the positive S1 in the same file.
- **Browser rate limit**: none — one per-user limit in e2e couples spec files (POLY-253 lesson 3); the limit is proven at tests/db.
