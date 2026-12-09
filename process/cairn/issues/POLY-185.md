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
updated: 2026-12-08
---

Three tidy-ups from POLY-129's security review, carried on POLY-143's inventory (`process/cairn/reviews/POLY-143/inventory-devops.md`, rows D26, D28, D29) and moved here when POLY-143 closed.

- [ ] D26: remove the `cross-spawn` override in `pnpm-workspace.yaml` once eslint's range allows it.
- [ ] D28: `apps/web/src/hooks.server.ts` has `__data.json` branches that never match; remove or fix them.
- [ ] D29: the members route reads every entity's members and then filters (`apps/web/src/routes/api/v1/entities/[id]/members/+server.ts`); query by entity.

## Comments

### @team-lead — 2026-12-08

From POLY-110 (architect, 2026-12-09). (1) An owner who signs in only through a provider and picks "Sign in again" on the export page lands on Settings sign-in, not back on the export page; no action is lost and `reauth-return.ts`'s closed key list is unchanged. Returning them to the export page is a tidy-up for here. (2) The General Ledger More menu's "Export this entity…" item was added in the shared `apps/web/src/routes/+layout.svelte`, shown only on the server's owner role. A mechanism for a page to supply its own More-menu items waits until a second page needs one.
