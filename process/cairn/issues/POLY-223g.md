---
id: POLY-223g
title: Infra: drill text for DR9 and DR12
status: done
milestone: POLY-M2
parent: POLY-223
blocked_by: []
assignee: devops-engineer
paths: [docs/INFRA/**, process/cairn/reviews/POLY-223/**, .github/workflows/**, infra/ci/**, tests/infra/**, scripts/cairn/tests/**]
stage: execute
estimate.cost_usd: "8.00"
actual.cost_usd: "1.0864"
actual.tokens: 3494646
actual.gate_cycles: 2
actual.wall_clock: 302
ratio: "0.14"
labels: []
priority: null
pr: null
created: 2026-12-14
updated: 2026-12-15
---

docs/INFRA text for the version-aware DR9 trigger list and the DR12 verifier pick (ruling §8.12, Addendum 2).

## Comments

### @team-lead — 2026-12-14

Scope widened: the CI backup job's cap goes from 20 to 25 minutes in this PR as a stopgap (the job runs 18 min 14 s green and was cancelled at the cap on run 49488332160); the split of drill.test.ts across shards is a follow-up.

### @team-lead — 2026-12-15

Scope widened again: the required cairn job fails on test_otel_receiver_watchdog_attribution.py because the receiver's shutdown flush (4.75 s measured, 52 git subprocesses in milestone_windows over 24 milestone files) races the test's 5 s wait. The waits go to 30 s here; caching milestone_windows is a follow-up.
