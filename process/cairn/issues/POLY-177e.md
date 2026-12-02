---
id: POLY-177e
title: Polish: tests and gate
status: done
milestone: POLY-M1
parent: POLY-177
blocked_by: []
assignee: qa-engineer
paths: [apps/web/tests/e2e/**, apps/web/src/**/*.test.ts, packages/mail/src/mail.test.ts, apps/worker/src/jobs/jobs.test.ts, tests/**, process/cairn/reviews/POLY-177/**, process/cairn/issues/POLY-177.md, process/cairn/issues/POLY-178.md, process/cairn/issues/POLY-177e.md]
stage: execute
estimate.cost_usd: "8.00"
estimate.gate_cycles: 2
actual.cost_usd: "7.9860"
actual.tokens: 55755520
actual.gate_cycles: 4
actual.wall_clock: 83
ratio: "1.00"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Every test of the ruling's §5, red first, the migration's test over existing rows, and the build gate.

## Acceptance criteria

- [x] Each §5 row's required assertion exists and was shown red. — process/cairn/reviews/POLY-177/red-run.md @ 3b22c036
- [x] Every `tests/db` file runs green on the tip with 0032. — process/cairn/reviews/POLY-177/gate.md (offers.test.ts 82/82 at 9ab58c7a)
- [x] `gate.md` names the sha, the commands and the e2e leg times against main. — process/cairn/reviews/POLY-177/gate.md
