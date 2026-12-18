# POLY-204 — QA verdict

qa-engineer, 2026-12-18. Build under test: the branch at a216b7bda (chromium), 0daacbfee (tests/db battery); the pins and tests that follow are
test-only (e60ce0413, a216b7bda, and the SC7 addition after it).

## Suites

| Suite | Where | Result | Time | CI cap |
|---|---|---|---|---|
| tests/db, whole battery, after a web build | local, 0daacbfee | 277 files, 6074 pass, 1 fail, 3 skip | 727 s | db job 15 min, 3 shards |
| that one fail (export-page total, a stale pin) | local, e60ce0413 | 11/11 pass | | |
| e2e chromium, whole suite | local, a216b7bda | 652 pass, 0 fail, 0 skip, 0 flaky | 8.1 min | e2e step 10 min, 2 shards |
| unit: worker, import, web src, tests/ci, tests/layers | local | pass | | |

The three skips predate POLY-204: web-server-limits (the slow-reader test) and search-unanalyzed ("spo", "pay"). The local run was 12.1 of 15 min
for the db job and 8.1 of 10 for e2e, within 20% of each cap, but CI splits both into shards (3 for db, 2 for e2e), so each shard runs well below the cap.

## Acceptance criteria

| Criterion | Proving tests |
|---|---|
| Sync now runs one poll for one connection and shows its batch result | tests/db/import-sync-request.test.ts (202 queued, pending, re-stamp, provider_limit, link_unhealthy); tests/db/import-schedule-due.test.ts ("a sync runs once", "inside the gap waits"); apps/worker/src/jobs/import-due.test.ts; apps/web/tests/e2e/connections-sync-cases.ts (press → Syncing, survives reload; pending; last-sync line; the available-again wording) |
| The import schedule is set per entity and the worker follows it | tests/db/import-schedule.test.ts (GET/PUT, four choices, audit, RLS, SC3 stamp); tests/db/import-schedule-due.test.ts (6h default, 12h, Off, first import under Off); apps/worker/src/jobs/import-poll.test.ts; apps/web/tests/e2e/settings-imports.spec.ts (order, default, Daily saves and persists) |
| A viewer sees no sync or schedule control | connections-sync-cases.ts (viewer: no sync-now, no retry-unlink, viewer wording); settings-imports.spec.ts (value as text, no select); tests/db/import-sync-request.test.ts and import-schedule.test.ts (viewer POST/PUT: byte-identical 404, SC12) |

## The six scope items

1. Sync now, one poll, its result: as criterion 1.
2. Schedule per entity in Settings, Every 6 hours default, 12 hours, Daily, Off: as criterion 2; settings-landing.spec.ts (the Imports row).
3. Viewers see neither control: as criterion 3.
4. Not tracked until the user chooses: tests/db/import-schedule.test.ts (default false, SC10, the migration changes the default only); import-link-post.test.ts (tracked false after a link); import-schedule-due.test.ts (SC8); connections.spec.ts (X and Escape leave each account Not tracked).
5. Retry unlink on a stuck unlink: tests/db/connections-unlink-route.test.ts (canAskAgain at 60 s / 121 s, who, re-stamp after step-up, SC11); connections-sync-cases.ts (shown past 120 s, not inside it).
6. Web's key-state start-up line has an event name: apps/web/src/lib/server/recipient.test.ts (`credential_public_key.state`, written through the real logger, main.ts calls it).

## Security conditions

Each of SC1–SC12 was planted alone and turned its own test red (evidence: the plant log, by message to the lead and seceng-204). SC2's plant is a
GRANT TO PUBLIC (roles.sql's default privileges already revoke PUBLIC EXECUTE); SC5's is the share's OFFSET; SC7's id-only match is red with a 409
on the manager-of-A-only test, as security-conditions.md @ 8f15bfa20 asks.

## Verdict

Pass, subject to CI green on the branch tip.
