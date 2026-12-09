---
id: POLY-110f
title: Build: export page in web
status: done
milestone: POLY-M2
parent: POLY-110
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, packages/ui/**, tests/**, process/cairn/reviews/POLY-110/**, process/cairn/issues/POLY-110.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore]
stage: execute
estimate.cost_usd: "22.00"
estimate.tokens: 60000000
estimate.gate_cycles: 3
actual.cost_usd: "7.4480"
actual.tokens: 42509106
actual.gate_cycles: 5
actual.wall_clock: 184
ratio: "0.34"
labels: [bloat]
priority: P1
pr: null
created: 2026-12-08
updated: 2026-12-09
---

The Settings export page with every drawn state, the stream download and the local header read, per the ruling's R10 row for frontend-lead.