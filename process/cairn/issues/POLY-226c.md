---
id: POLY-226c
title: Dashboard rows: the tests
status: in-progress
milestone: POLY-M2d
parent: POLY-226
blocked_by: []
assignee: qa-engineer
paths: [apps/web/**, packages/**, docs/DESIGN/**, tests/**, layers.json, eslint.config.js, process/cairn/reviews/POLY-226/**, process/cairn/issues/POLY-226.md, infra/ci/changes.mjs]
labels: [dashboard]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-16
---

Red tests first for the read and the screen, then the validate run.

## Acceptance criteria
- [x] The part of POLY-226 named above is done, with the tests that prove it green on the pushed sha. Green @ 30fdfc756: reviews/POLY-226/validation.md.