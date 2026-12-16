---
id: POLY-225g
title: Header search: the dialog
status: in-progress
milestone: POLY-M2d
parent: POLY-225
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, packages/ui/**, docs/DESIGN/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, .gitignore, infra/ci/**, process/cairn/reviews/POLY-225/**, process/cairn/issues/POLY-225.md]
labels: [search]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

The dialog, its three triggers and the result rows, as drawn in search.html.

## Acceptance criteria
- [x] The rows of the ruling's table (process/cairn/reviews/POLY-225/ruling.md §6) that name this role are done, with their tests green on the pushed sha.

## Comments

### @frontend-lead — 2026-12-16

Done at 1c3907a7a (dialog, sidebar row, ⌘K / Ctrl K, phone button, result rows; ruling §4, §5, SC4, SC5). Proof: apps/web/tests/e2e/search.spec.ts 23/23 on 075a5f28d and in qa-225's validate at 484f544a1; apps/web/src/lib/search/view.test.ts, the web unit suite and tests/layers green; svelte-check and eslint clean. Built shots of every drawn state at 1280 and 390, stubbed and on the real route; ux-m2d's design pass on 075a5f28d.
