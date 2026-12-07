---
id: POLY-166f
title: Build: locked states in web
status: done
milestone: POLY-M2
parent: POLY-166
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, packages/ui/**, packages/tenancy/**, tests/**, process/cairn/reviews/POLY-166/**, process/cairn/issues/POLY-166.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore]
stage: execute
estimate.cost_usd: "22.00"
estimate.tokens: 60000000
estimate.gate_cycles: 3
actual.cost_usd: "5.5080"
actual.tokens: 23217885
actual.gate_cycles: 4
actual.wall_clock: 60
ratio: "0.25"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-07
updated: 2026-12-07
---

The greyed-out states in web and the removal of the single redirect, for POLY-166.