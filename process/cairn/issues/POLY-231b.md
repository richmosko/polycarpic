---
id: POLY-231b
title: Lane order: the build
status: done
milestone: POLY-D
parent: POLY-231
blocked_by: []
assignee: frontend-lead
paths: [scripts/**, tests/**, infra/ci/**, .github/workflows/**, package.json, pnpm-lock.yaml, .gitignore, process/TRACKER.md, process/cairn/milestones/**, process/cairn/majors/**, process/cairn/config.yml, process/cairn/reviews/POLY-231/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "12.00"
estimate.gate_cycles: 1
actual.cost_usd: null
actual.tokens: null
actual.gate_cycles: 2
actual.wall_clock: 18
labels: [bloat]
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The build of POLY-231: one milestone comparison for the board, the `after` field and its lint.

## Acceptance criteria
- [ ] The build passes qa's tests and the architect's review.