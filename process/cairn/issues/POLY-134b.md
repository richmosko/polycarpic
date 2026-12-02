---
id: POLY-134b
title: Follow-ups: cookie tests and Secure
status: done
milestone: POLY-M1
parent: POLY-134
blocked_by: []
assignee: frontend-lead
paths: [apps/web/src/hooks.server.test.ts, apps/web/src/lib/shell/sidebar-state.ts, apps/web/src/lib/shell/theme.ts, apps/web/src/lib/shell/sidebar-state.test.ts, apps/web/src/lib/shell/theme.test.ts, process/cairn/issues/POLY-134b.md]
stage: execute
estimate.cost_usd: "5.00"
estimate.gate_cycles: 2
actual.cost_usd: "0.4337"
actual.tokens: 1621175
actual.gate_cycles: 2
actual.wall_clock: 9
ratio: "0.09"
labels: []
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Inventory rows B2 and B10: the `sidebar:state` hook test, and `Secure` on https for `sidebar:state` and `poly-theme`.

## Acceptance criteria

- [ ] B2's cases exist in `hooks.server.test.ts` and were shown red on both planted faults.
- [ ] Both cookies carry `Secure` on https, with the exact-string tests of B10 shown red first.