---
id: POLY-229
title: CI: split the backup job
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-229.md, .github/workflows/**, infra/**, tests/**, scripts/**, package.json, pnpm-lock.yaml, docs/INFRA/**, docs/*/*.pdf, process/cairn/reviews/POLY-229/**]
labels: [ci, tooling]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/237
created: 2026-12-15
updated: 2026-12-15
---

The CI `backup` job ran 11 min 20 s before POLY-223 and 14 to 19 min after (tests 1067 s green, 1172 s on a plant run, which hit the 20-minute cap and was cancelled). POLY-223 raised the cap to 25 as a stopgap (51f52afe). drill.test.ts gained 9 cases at about 33 s each. Measurement: temp/poly-223-handoffs/2026-12-15-devops-engineer-backup-job-cap.md.

Also here: the `image` job's provision test runs `docker build` with no retry and failed once on ETIMEDOUT (run 49488409313); 9 tests failed in 0 ms without running.

Tier: Light (a CI and tooling follow-up with no change in behaviour on a guarded path). Roster: devops-engineer; the builder changes the tests with the code; the lead reads the diff; CI is the check.

## Acceptance criteria
- [x] The backup tests run in shards (as POLY-214 did for db); drill.test.ts is split so that no shard runs past about 7 minutes, and each shard's cap sits at least 50% above its measured time. (run 49512516381 on a8045390, green: four shards of 6 m 54 s, 6 m 9 s, 6 m 58 s and 6 m 19 s against a 15-minute cap, 115% above the longest; tests/ci/backup-shards.test.ts pins the partition and the matrix.)
- [x] The summary job still fails when any shard fails or is cancelled. (tests/ci/aggregate.test.ts: `backup` failure and cancelled -> red, and a skipped backup job with the key on -> red; a matrix job's `needs.backup.result` is failure or cancelled when any shard is.)
- [x] A test's `docker build` that times out is retried once, or fails with a message naming the timeout. (tests/infra/provision/box.ts `build()`: retry once on ETIMEDOUT, the second failure names it; image job green in run 49512516381.)
- [x] INFRA states the shard layout. (docs/INFRA/index.html 1.3.65, "Backup suite shards".)

## Comments

### @team-lead — 2026-12-15

Feature started. Branch: `feature/poly-229-ci-split-backup-job`. Tier: Light. Runs beside the other POLY-D loop of 2026-12-15; the two touch disjoint files.

### @team-lead — 2026-12-15

PR opened: https://github.com/richmosko/polycarpic/pull/237. Light tier: CI is the check; the merge waits for the Principal.

### @team-lead — 2026-12-15

CI green on the PR's own full run (49516529592). Merging via PR #237 on the Principal's word. Closing. Follow-ups for POLY-187: the lint job's 10-minute cap, no fault-injection test for the docker build retry.
