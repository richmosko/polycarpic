---
id: POLY-202b
title: Couple persona: tests and staging steps
status: done
milestone: POLY-M2c
parent: POLY-202
blocked_by: []
assignee: qa-engineer
paths: [packages/**, apps/**, tests/**, infra/ci/**, scripts/layers/**, .github/workflows/**, layers.json, eslint.config.js, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, docs/**, process/cairn/reviews/POLY-202/**, process/cairn/issues/POLY-202.md]
labels: [import]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/260
created: 2026-12-17
updated: 2026-12-17
---

The red tests, the steps for populating staging and their one run here, then the validate run.

## Acceptance criteria
- [x] Every criterion of POLY-202 has a test that was red first, and the validate run is recorded on one sha. (validation.md @ 6be560bc7)
