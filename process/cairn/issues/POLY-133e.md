---
id: POLY-133e
title: Selector: build
status: done
milestone: POLY-M1
parent: POLY-133
blocked_by: []
assignee: frontend-lead
paths: [apps/web/src/lib/shell/**, apps/web/src/routes/+layout.server.ts, apps/web/src/routes/+layout.svelte, apps/web/src/routes/+page.server.ts, apps/web/src/app.css, apps/web/src/app.html, packages/auth/src/web.ts, process/cairn/issues/POLY-133e.md]
stage: execute
estimate.cost_usd: "22.00"
estimate.gate_cycles: 2
actual.cost_usd: "2.6887"
actual.tokens: 13673701
actual.gate_cycles: 8
actual.wall_clock: 64
ratio: "0.12"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

The build of ruling R1–R8 and Addendum 1 (the phone sheet), against qa's tests and the drawn screens of POLY-133b.

## Acceptance criteria

- [ ] `shell-data.ts` greens qa's thin slice before any component changes.
- [ ] R1–R8 are built and qa's suite is green on the pushed sha.
- [ ] Screenshots of every drawn state, desktop and 390px, light and dark, are handed to the lead.
