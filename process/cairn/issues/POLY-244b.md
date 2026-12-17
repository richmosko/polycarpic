---
id: POLY-244b
title: Faster reads: tests and measurements
status: done
milestone: POLY-M2c
parent: POLY-244
blocked_by: []
assignee: qa-engineer
paths: [packages/**, apps/**, tests/**, infra/ci/**, scripts/layers/**, .github/workflows/**, layers.json, eslint.config.js, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, docs/ARCH/**, process/cairn/reviews/POLY-244/**, process/cairn/issues/POLY-244.md]
labels: [performance]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/259
created: 2026-12-17
updated: 2026-12-17
---

The red tests, the measurements on parent and build, then the validate run.

## Acceptance criteria
- [x] Every criterion of POLY-244 has a test that was red first, or a recorded measurement, on one sha. (77e7dea0a; validation.md)
