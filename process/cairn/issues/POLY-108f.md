---
id: POLY-108f
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-108
blocked_by: []
assignee: qa-engineer
paths: [tests/db/**, packages/ledger/src/custodial.test.ts, tests/layers/**, apps/web/tests/e2e/**, apps/web/src/lib/api/custodial-contract.test.ts, apps/web/src/lib/custodial/view.test.ts, apps/web/src/routes/custodial-accounts/page.ssr.test.ts, infra/ci/changes.mjs, tests/ci/**, process/cairn/reviews/POLY-108/**, process/cairn/issues/POLY-108.md]
stage: review
estimate.cost_usd: "40.00"
estimate.gate_cycles: 4
actual.cost_usd: "14.3178"
actual.tokens: 84556335
actual.gate_cycles: 11
actual.wall_clock: 370
ratio: "0.36"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-04
updated: 2026-12-04
---

qa-engineer on POLY-108: red tests first (db, ledger unit, API, lint cases, e2e), the existing tests the ruling §9.2 changes, planted faults, the gate.

## Acceptance criteria

- [ ] `process/cairn/reviews/POLY-108/red-run.md` and `gate.md` are written and the gate is signed.