---
id: POLY-109c
title: Validate: red tests and gate
status: done
milestone: POLY-M2
parent: POLY-109
blocked_by: []
assignee: qa-engineer
paths: [packages/ledger/**, apps/worker/src/jobs/**, infra/ci/**, .github/workflows/**, scripts/layers/**, tests/**, process/cairn/reviews/POLY-109/**, process/cairn/issues/POLY-109.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore, packages/config/**, packages/mail/**, packages/db/**, packages/tenancy/**]
stage: review
estimate.cost_usd: "45.00"
estimate.tokens: 120000000
estimate.gate_cycles: 4
actual.cost_usd: "12.8954"
actual.tokens: 64470974
actual.gate_cycles: 11
actual.wall_clock: 203
ratio: "0.29"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-06
updated: 2026-12-07
---

Sub-issue of POLY-109. Scope and order: `process/cairn/reviews/POLY-109/architect-ruling.md` (§12 who builds what) and the parent's criteria.

## Acceptance criteria

- [ ] Red tests from the ruling on origin before each build row; the gate run on the final sha, one container suite at a time.
