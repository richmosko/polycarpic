---
id: POLY-191f
title: Validate: seam, red tests and gate
status: done
milestone: POLY-M2
parent: POLY-191
blocked_by: []
assignee: qa-engineer
paths: [tests/**, packages/posting/src/**, packages/ledger/src/**, apps/web/src/lib/api/**, apps/web/src/lib/transactions/**, apps/web/src/routes/transactions/**, apps/web/tests/e2e/**, infra/ci/changes.mjs, infra/ci/**, process/cairn/reviews/POLY-191/**, process/cairn/issues/POLY-191.md, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, apps/*/package.json, packages/*/package.json, .gitignore, packages/config/src/log.test.ts, packages/config/src/log-seceng.test.ts]
stage: review
estimate.cost_usd: "60.00"
estimate.gate_cycles: 4
actual.cost_usd: "18.9006"
actual.tokens: 94600310
actual.gate_cycles: 14
actual.wall_clock: 568
ratio: "0.32"
labels: [tests, bloat]
priority: P1
pr: null
created: 2026-12-06
updated: 2026-12-06
---

Sub-issue of POLY-191. Scope: process/cairn/reviews/POLY-191/architect-ruling.md §10 and seceng-conditions.md.

## Acceptance criteria

- [ ] The test seam, red tests for every ruled row and seceng's wrong-build tests 1 to 47, and the gate verdict.