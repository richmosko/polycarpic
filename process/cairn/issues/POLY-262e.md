---
id: POLY-262e
title: Chart and picker fixes: picker reads
status: done
milestone: POLY-M2c
parent: POLY-262
blocked_by: []
assignee: backend-lead
paths: [packages/**, apps/**, tests/**, infra/**, scripts/**, .github/workflows/**, layers.json, eslint.config.js, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, tsconfig.json, docs/**, process/cairn/reviews/POLY-262/**, process/cairn/issues/**]
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/268
created: 2026-12-20
updated: 2026-12-20
---

The two account-list reads behind Review and Post and New journal entry return parentId and the in-between parent rows, per the ruling's K3.

## Acceptance criteria
- [ ] The reads return what K3 names, under the same entity and role path as before, and qa's tests for them pass.