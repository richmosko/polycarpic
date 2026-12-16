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
- [x] The rows of the ruling's table (process/cairn/reviews/POLY-225/ruling.md §6) that name this role are done, with their tests green on the pushed sha.

## Comments

### @backend-lead — 2026-12-16

Build green at 484f544a1 (qa-225's validate run on 710e7010d's merge). Proven by: tests/db/search-{migration,rls,reads,tsquery,routes,cost,timing}.test.ts, pgTAP 02_rls_catalog and 11_poly_app_grants, tests/layers/poly-225-search-{sql,array}.test.ts, apps/web/src/lib/server/search-slots.test.ts, packages/posting/src/search.test.ts, posting-post, export-lists, ledger-chain-text, chain-vectors. Built: 0062 (steps 1-6), ledger and posting search statements with the bound array on every read, Addendum 1 settings, the route, the search rate action, the slots, OpenAPI, neverExport, the chain field list.
