---
id: POLY-190c
title: Tests for the drill and rules
status: todo
milestone: POLY-M2c
parent: POLY-190
blocked_by: []
assignee: qa-engineer
paths: [packages/**, apps/**, tests/**, infra/**, scripts/layers/**, .github/workflows/**, layers.json, eslint.config.js, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, tsconfig.json, process/cairn/reviews/POLY-190/**, process/cairn/issues/POLY-190.md]
labels: [ledger, infra]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

The red tests before the build, the planted faults, then the validate run.

## Acceptance criteria
- [ ] Every criterion of POLY-190 has a test that was red before the build or on a planted fault, and the validate run is recorded on one sha.
