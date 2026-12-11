---
id: POLY-214
title: CI: split the db job
status: done
milestone: POLY-M2
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-214.md, .github/workflows/**, infra/ci/**, tests/ci/**, tests/workflow/**, tests/db/**, tests/infra/**, scripts/cairn/**, package.json, docs/INFRA/**, docs/ARCH/**, docs/*/*.pdf, process/WORKFLOW.md, process/STATE.md, process/cairn/reviews/POLY-214/**]
labels: [ci, tooling]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/221
created: 2026-12-11
updated: 2026-12-11
---

The CI `db` job runs the whole database battery in one job: one Postgres container, a parallel group of files, then a serial group. It hit its 15-minute cap on PR #218 (POLY-210), the Principal raised the cap to 25 as a stopgap, and the last full run took 17:46. Every PR's CI is bounded by this job and each Full loop adds database tests. This issue splits the battery into two CI jobs that run side by side, so each finishes well under 10 minutes, and brings the cap back down. Moved out of the umbrella POLY-187 (its "same-day median" item and the comment of 2026-12-10) on the Principal's word, 2026-12-11.

Tier: Light (a CI follow-up with no change in behaviour on a guarded path). Roster: devops-engineer; the lead reads the diff; CI is the check.

## Acceptance criteria

- [x] The database battery runs as two CI jobs (or two shards of one matrix job) side by side, each with its own Postgres container; the serial group runs in one of them or in its own, and devops says which and why. — tests/ci/ci-workflow.test.ts: `db is a matrix of shards 1..SHARD_COUNT`; three shards, each its own Postgres container. The serial group is split across all three by its place in the SERIAL list (4/4/3), because the web-server files that build and drive Chromium are its slow part and one shard holding it all would set the pace; each shard runs its serial files after its parallel ones (POLY-141 order kept).
- [x] Every `tests/db` file runs in exactly one shard on a full run: a test or a preflight step fails when a file is in no shard or in two, and the count of files run across the shards equals the count on disk. — tests/ci/db-shards.test.ts: `every tests/db file is in exactly one shard, and the shard counts add up to the count on disk`, `a full run through the selector prints each file once across the shards`, `no *.test.ts sits in a tests/db subfolder`; run 48868927949: 47 + 63 + 54 = 164 files.
- [x] The per-area filter (`DB_AUTH`, `DB_TENANCY`, `DB_MIGRATE`, `DB_OPS` and the area map) still decides what runs on a PR, and a PR that needs no database tests still skips both. — tests/ci/db-shards.test.ts: `an area selection splits the same way`; area map and filter unchanged (db-areas.test.ts, db-filter-imports.test.ts green), and ci-workflow.test.ts `the db job is still gated on db alone`.
- [x] The aggregate `app` job and any guard that names the `db` job (`tests/ci`, `tests/workflow`, the job report, the CI timing ingest) cover every shard: a red shard turns the PR red. The tests that pin the job are updated, never removed. — tests/ci/ci-workflow.test.ts: `db is a matrix of shards ... uploads its own timing artifact`, `db: the check directly follows the battery` (auth-row on shard 1); tests/ci/aggregate.test.ts unchanged and green (the matrix result is red on any red or cancelled shard); artifacts `ci-test-runs-db-<n>` keep the ingest pattern `ci-test-runs-*`.
- [x] On a full dispatched run each shard finishes in under 10 minutes; the two times are recorded on this issue beside the 17:46 of the single job (run 48735676303 is the same-day control on the old layout). — run 48868927949 on a6c0a72d: db (1) 4:47, db (2) 7:18, db (3) 4:20, against 17:46 unsplit (control 48735676303); the two-shard run 48865818429 was 9:53 and 9:40.
- [x] `timeout-minutes` comes back down to 15 or lower on each shard, and the pin test follows. — tests/ci/ci-workflow.test.ts: `timeouts: lint 10, unit 15, e2e 15, db 15 (each shard), image 20, others 5`.
- [x] Nothing else changes: no test file is edited to make it fit a shard, and the local commands for running `tests/db` work as before. — no tests/db file edited; without DB_SHARD `changes.mjs --db-select` prints `all` as before, pinned by tests/ci/db-shards.test.ts `no DB_SHARD still prints all`.

## Comments

### @team-lead — 2026-12-11

Feature started. Branch: `feature/poly-214-ci-split-db-job`. Tier: Light; roster devops-engineer. The Principal authorized the loop to run to completion and merge (2026-12-11).

### @team-lead — 2026-12-11

Runs and review (2026-12-11). Full dispatched run 48868927949 green on a6c0a72d, every job: db (1) 4:47 (47 files), db (2) 7:18 (63), db (3) 4:20 (54); the run took 15:34 end to end against about 19 for the single job. The two-shard run 48865818429 on d2fc8501 gave 9:53 and 9:40, 7 seconds under the target, so the lead asked for three. Its image, backup and provision jobs failed on Docker Hub token errors (dockerstatus: partial degradation) and passed on the next run. The slowest CI job is now backup at 14:53 of 20.
seceng read a6c0a72d by message (no file): pass on the auth-row guarantee (POLY-101 B2) and on a red or cancelled shard turning the PR red; one low finding, that a test file in a tests/db subfolder would run in no shard, closed in 019ff90e by a preflight test; one stale comment, fixed. `pnpm pre-pr` on d2fc8501 failed only the Compose-version and actionlint steps, both for this Mac's tool versions (POLY-187).

### @team-lead — 2026-12-11

Merging via PR #221 on the Principal's authorization for this loop (2026-12-11), once the PR's own run is green on the head with all three shards. Closing.
