---
id: POLY-225e
title: Header search: the tests
status: done
milestone: POLY-M2d
parent: POLY-225
blocked_by: []
assignee: qa-engineer
paths: [apps/web/**, packages/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, .gitignore, infra/ci/**, process/cairn/reviews/POLY-225/**, process/cairn/issues/POLY-225.md]
labels: [search]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

Red tests first, each shown red on its planted fault, then the validate run.

## Acceptance criteria
- [x] The rows of the ruling's table (process/cairn/reviews/POLY-225/ruling.md §6) that name this role are done, with their tests green on the pushed sha. Green @ 484f544a1: reviews/POLY-225/validation.md.