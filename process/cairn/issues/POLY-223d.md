---
id: POLY-223d
title: Build: migration, chain v2, posting and route
status: done
milestone: POLY-M2
parent: POLY-223
blocked_by: []
assignee: backend-lead
paths: [packages/**, apps/web/src/routes/api/**, apps/web/src/lib/api/**, apps/web/src/lib/server/**, apps/web/openapi/**, infra/**, scripts/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, .gitignore, .github/workflows/**, infra/ci/**, scripts/layers/**, process/cairn/reviews/POLY-223/**, process/cairn/issues/POLY-223.md, process/cairn/issues/POLY-189.md, process/cairn/issues/POLY-71.md, apps/web/tests/e2e/serve.ts, docs/DESIGN/index.html, docs/DESIGN/screen.css, process/STATE.md]
stage: execute
estimate.cost_usd: "32.00"
estimate.gate_cycles: 8
actual.cost_usd: "7.1834"
actual.tokens: 19854014
actual.gate_cycles: 4
actual.wall_clock: 298
ratio: "0.22"
labels: []
priority: null
pr: null
created: 2026-12-14
updated: 2026-12-14
---

The combine migration, the chain's second version in the verifier, export and restore drill, the posting function and the route. Parent: POLY-223.

## Comments

### @team-lead — 2026-12-14

Paths widened for the one merge of origin/main (d1d36c35) into this branch: three files both loops changed, and STATE.md taken from main.
