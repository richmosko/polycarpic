---
id: POLY-185
title: Web tidy-ups from POLY-129
status: backlog
milestone: POLY-M2
parent: null
blocked_by: []
assignee: frontend-lead
labels: [web]
priority: P3
pr: null
created: 2026-12-03
updated: 2026-12-03
---

Three tidy-ups from POLY-129's security review, carried on POLY-143's inventory (`process/cairn/reviews/POLY-143/inventory-devops.md`, rows D26, D28, D29) and moved here when POLY-143 closed.

- [ ] D26: remove the `cross-spawn` override in `pnpm-workspace.yaml` once eslint's range allows it.
- [ ] D28: `apps/web/src/hooks.server.ts` has `__data.json` branches that never match; remove or fix them.
- [ ] D29: the members route reads every entity's members and then filters (`apps/web/src/routes/api/v1/entities/[id]/members/+server.ts`); query by entity.