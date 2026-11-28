---
id: POLY-88e
title: Providers build
status: in-progress
milestone: POLY-M1
parent: POLY-88
blocked_by: []
assignee: backend-lead
paths: [process/cairn/issues/POLY-88.md, process/cairn/reviews/POLY-88/**, process/cairn/issues/POLY-88e.md, packages/**, apps/auth/**, apps/worker/**, apps/web/src/hooks.server.ts, layers.json, eslint.config.js, scripts/layers/**, package.json, pnpm-lock.yaml, infra/**, docs/INFRA/**]
stage: execute
estimate.cost_usd: "14.00"
estimate.gate_cycles: 3
labels: []
priority: null
pr: null
created: 2026-11-28
updated: 2026-11-28
---

Backend build for POLY-88: provider configuration in the sign-in service, the definers refuse a null token, the token carried through the redirect, the held sign-in redirect, the provider call timeout.