---
id: POLY-109d
title: Build: chain, verifier and head
status: in-progress
milestone: POLY-M2
parent: POLY-109
blocked_by: []
assignee: backend-lead
paths: [packages/db/**, packages/ledger/**, packages/mail/**, packages/config/**, apps/worker/**, infra/postgres/gate-check.sql, tests/**, process/cairn/reviews/POLY-109/**, process/cairn/issues/POLY-109.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore]
stage: execute
estimate.cost_usd: "50.00"
estimate.tokens: 130000000
estimate.gate_cycles: 4
labels: []
priority: P2
pr: null
created: 2026-12-06
updated: 2026-12-07
---

Sub-issue of POLY-109. Scope and order: `process/cairn/reviews/POLY-109/architect-ruling.md` (§12 who builds what) and the parent's criteria.

## Acceptance criteria

- [ ] Migrations 0041 and 0042, the encoding spec, verify-v1.sql, the verifier job, the mails, the operator address and head(), green against qa's tests.
