---
id: POLY-171c
title: Reset: failing tests
status: done
milestone: POLY-M1
parent: POLY-171
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/issues/POLY-171.md, process/cairn/issues/POLY-171c.md, process/cairn/reviews/POLY-171/**, tests/infra/ops/test_cli.py, tests/infra/ops/fixtures/**, tests/db/second-step-reset.test.ts, tests/db/worker-mail-jobs.test.ts, tests/db/gate-check.test.ts, tests/db/auth-method-hold.test.ts, tests/db/helpers/**, packages/mail/src/mail.test.ts]
stage: execute
estimate.cost_usd: "6.00"
estimate.gate_cycles: 2
actual.cost_usd: "4.5417"
actual.tokens: 22598436
actual.gate_cycles: 3
actual.wall_clock: 57
ratio: "0.76"
labels: [auth, security, bloat]
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-29
---

The failing tests from the ruling and seceng's conditions, then the verdict. Paths are set from the ruling.