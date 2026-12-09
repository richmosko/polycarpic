---
id: POLY-185
title: Web tidy-ups from POLY-129
status: done
milestone: POLY-M2
parent: null
blocked_by: []
assignee: frontend-lead
labels: [web]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/211
created: 2026-12-03
updated: 2026-12-09
---

Three tidy-ups from POLY-129's security review, carried on POLY-143's inventory (`process/cairn/reviews/POLY-143/inventory-devops.md`, rows D26, D28, D29) and moved here when POLY-143 closed.

- [x] D26: remove the `cross-spawn` override in `pnpm-workspace.yaml` once eslint's range allows it. — `pnpm-lock.yaml`: no `cross-spawn` below 7.1 resolves after the override's removal (frozen-lockfile install), and CI's `pnpm audit --audit-level high` job (ci.yml, "Dependency audit") passes
- [x] D28: `apps/web/src/hooks.server.ts` has `__data.json` branches that never match; remove or fix them. — `apps/web/src/hooks.server.datarequest.test.ts`: the 34 data-request pins (Kit's stripped pathname + `isDataRequest`), red on prefix-public, prefix-set-up and no-store faults
- [x] D29: the members route reads every entity's members and then filters (`apps/web/src/routes/api/v1/entities/[id]/members/+server.ts`); query by entity. — `tests/db/entities-api.test.ts`: "POLY-185 D29: a caller of two entities gets each one's members and nothing of the other…" (8 red with the WHERE dropped)

## Comments

### @team-lead — 2026-12-08

From POLY-110 (architect, 2026-12-09). (1) An owner who signs in only through a provider and picks "Sign in again" on the export page lands on Settings sign-in, not back on the export page; no action is lost and `reauth-return.ts`'s closed key list is unchanged. Returning them to the export page is a tidy-up for here. (2) The General Ledger More menu's "Export this entity…" item was added in the shared `apps/web/src/routes/+layout.svelte`, shown only on the server's owner role. A mechanism for a page to supply its own More-menu items waits until a second page needs one.

### @team-lead — 2026-12-09

Feature started. Branch: `feature/poly-185-web-tidy-ups`. Tier: Standard, folded with POLY-200's measurement (Principal, 2026-12-09: drive on the lead's recommendations, merge when done). One reviewer: seceng, because D28 and the re-auth return are in the request hook and the sign-in flow. This plan stands in for a ruling.

**In this loop**
1. D26: drop the `cross-spawn` override in `pnpm-workspace.yaml` if eslint's own range now resolves to 7.1 or later; if it does not, leave it and say so here.
2. D28: the `__data.json` branches in `apps/web/src/hooks.server.ts`. First establish by test which of them can match a real request (Kit's data requests); remove the ones that cannot, keep and test the ones that can. The hook stays fail-closed: no path becomes public that is not public today.
3. D29: the members route queries by entity; same response, same 404 for a non-member.
4. An owner who signs in only through a provider and picks "Sign in again" on the export page returns to the export page. `reauth-return.ts` keeps a closed list of return keys; this adds one key, never an open redirect.
5. POLY-200, second criterion: the journal post's cost under the lock, measured again with the POLY-166 harness (`temp/poly-166-handoffs/qa-166/poly-166-bench/` in the main checkout), recorded in `process/cairn/reviews/POLY-200/hot-path.md`.

**Not in this loop:** the More-menu mechanism (waits for a second page). POLY-200's other criteria stay open on POLY-200: the co-owner notice (needs POLY-193's list and a design), the audit-row measurement and the roll-up map (their screens do not exist), and the staging read (the Principal's box).

**Stops the loop:** the measurement over 1.25 (a change to `app.has_role` or a policy is Full tier), a migration, any path made public, or any risk acceptance.

### @team-lead — 2026-12-09

Added as item 6 (2026-12-09, from the designer's POLY-110 built-compare, row 6, never recorded as fixed): on the export page at phone width, in the check-ok and check-changed states, the Match/Differs badge wraps under the hash; the design keeps it on the same line, to the right of the hash. Confirm it still wraps before changing anything. The full comparison is now `process/cairn/reviews/POLY-110/design-compare.md`.

### @team-lead — 2026-12-09

Validate passed; merging via PR #211. Closing. seceng approved 3bceb36a and the delta at 4ee93ead (`process/cairn/reviews/POLY-185/security-review.md`); the dispatched CI run on 3bceb36a was green on every job. Added in the loop on the lead's decision: the hook refuses every remote-function request (review advisory A1). POLY-200's second criterion was measured, not ticked: see POLY-200 and POLY-189.
