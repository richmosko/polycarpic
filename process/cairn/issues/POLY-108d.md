---
id: POLY-108d
title: Build: migrations and ledger module
status: done
milestone: POLY-M2
parent: POLY-108
blocked_by: []
assignee: backend-lead
paths: [packages/db/migrations/**, packages/db/src/schema/**, packages/db/sql/definers.json, packages/ledger/src/index.ts, packages/ledger/src/index.test.ts, packages/ledger/src/custodial.ts, packages/ledger/src/errors.ts, scripts/layers/**, layers.json, eslint.config.js]
stage: execute
estimate.cost_usd: "30.00"
estimate.gate_cycles: 3
actual.cost_usd: "4.1293"
actual.tokens: 19102297
actual.gate_cycles: 3
actual.wall_clock: 284
ratio: "0.14"
labels: []
priority: P2
pr: null
created: 2026-12-04
updated: 2026-12-04
---

backend-lead on POLY-108: migrations 0035 and 0036, the schema, `packages/ledger/src/custodial.ts` and its export, the journal-SQL lint rule (POLY-189 U5), per `process/cairn/reviews/POLY-108/arch-ruling.md` §1 to §3, §6.

## Acceptance criteria

- [ ] Every row of the ruling assigned to backend-lead is built and qa has run it green.