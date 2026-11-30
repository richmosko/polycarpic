---
id: POLY-171e
title: Reset: email to the owner
status: done
milestone: POLY-M1
parent: POLY-171
blocked_by: []
assignee: backend-lead
paths: [process/cairn/issues/POLY-171e.md, packages/db/migrations/0026_*.sql, packages/db/migrations/meta/**, packages/db/src/schema/second-step.ts, packages/mail/src/templates.ts, packages/mail/src/index.ts, apps/worker/src/jobs/mail.ts, apps/worker/src/cli/user-reset-mfa.ts, infra/postgres/gate-check.sql]
stage: execute
estimate.cost_usd: "8.00"
estimate.gate_cycles: 2
actual.cost_usd: "0.6653"
actual.tokens: 1535840
actual.gate_cycles: 1
actual.wall_clock: 24
ratio: "0.08"
labels: [auth, security]
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-29
---

The owner is emailed when an operator resets their second step. Paths are set from the ruling.