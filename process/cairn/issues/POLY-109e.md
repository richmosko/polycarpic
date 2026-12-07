---
id: POLY-109e
title: Build: drill, status item, provision
status: done
milestone: POLY-M2
parent: POLY-109
blocked_by: []
assignee: devops-engineer
paths: [infra/**, docs/INFRA/**, .github/workflows/**, tests/**, process/cairn/reviews/POLY-109/**, process/cairn/issues/POLY-109.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore]
stage: execute
estimate.cost_usd: "25.00"
estimate.tokens: 60000000
estimate.gate_cycles: 3
actual.cost_usd: "6.7673"
actual.tokens: 32729564
actual.gate_cycles: 4
actual.wall_clock: 153
ratio: "0.27"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-06
updated: 2026-12-07
---

Sub-issue of POLY-109. Scope and order: `process/cairn/reviews/POLY-109/architect-ruling.md` (§12 who builds what) and the parent's criteria.

## Acceptance criteria

- [ ] LEDGER_TRIGGERS at 56 schema-qualified entries, DR12 running verify-v1.sql, the status item, provision's alert-email option and the compose env file, green against qa's tests.
