---
id: POLY-225f
title: Header search: migration, read and route
status: in-progress
milestone: POLY-M2d
parent: POLY-225
blocked_by: []
assignee: backend-lead
paths: [packages/**, apps/web/**, docs/ARCH/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, .gitignore, infra/ci/**, process/cairn/reviews/POLY-225/**, process/cairn/issues/POLY-225.md]
labels: [search]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

Migration 0062, the search read and POST /api/v1/me/search.

## Acceptance criteria
- [ ] The rows of the ruling's table (process/cairn/reviews/POLY-225/ruling.md §6) that name this role are done, with their tests green on the pushed sha.