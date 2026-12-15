---
id: POLY-229
title: CI: split the backup job
status: todo
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: [ci, tooling]
priority: P1
pr: null
created: 2026-12-15
updated: 2026-12-15
---

The CI `backup` job ran 11 min 20 s before POLY-223 and 14 to 19 min after (tests 1067 s green, 1172 s on a plant run, which hit the 20-minute cap and was cancelled). POLY-223 raised the cap to 25 as a stopgap (51f52afe). drill.test.ts gained 9 cases at about 33 s each. Measurement: temp/poly-223-handoffs/2026-12-15-devops-engineer-backup-job-cap.md.

Also here: the `image` job's provision test runs `docker build` with no retry and failed once on ETIMEDOUT (run 49488409313); 9 tests failed in 0 ms without running.

## Acceptance criteria
- [ ] The backup tests run in shards (as POLY-214 did for db); drill.test.ts is split so that no shard runs past about 7 minutes, and each shard's cap sits at least 50% above its measured time.
- [ ] The summary job still fails when any shard fails or is cancelled.
- [ ] A test's `docker build` that times out is retried once, or fails with a message naming the timeout.
- [ ] INFRA states the shard layout.