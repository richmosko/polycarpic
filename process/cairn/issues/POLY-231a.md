---
id: POLY-231a
title: Lane order: tests and validate
status: in-progress
milestone: POLY-D
parent: POLY-231
blocked_by: []
assignee: qa-engineer
paths: [scripts/**, tests/**, infra/ci/**, .github/workflows/**, package.json, pnpm-lock.yaml, .gitignore, process/TRACKER.md, process/cairn/milestones/**, process/cairn/majors/**, process/cairn/config.yml, process/cairn/reviews/POLY-231/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "8.00"
estimate.gate_cycles: 1
labels: []
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The failing tests for POLY-231 first, then Validate and the ticking of its criteria.

## Acceptance criteria
- [ ] Red tests for the three keys are pushed before the build and are red on today's code; every criterion of POLY-231 is ticked with its proving test.