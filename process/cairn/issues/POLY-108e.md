---
id: POLY-108e
title: Build: Custodial Accounts page and API
status: done
milestone: POLY-M2
parent: POLY-108
blocked_by: []
assignee: frontend-lead
paths: [apps/web/src/routes/custodial-accounts/**, apps/web/src/routes/api/v1/entities/*/custodial-accounts/**, apps/web/src/lib/custodial/**, apps/web/src/lib/format/**, apps/web/src/lib/api/schemas.ts, apps/web/src/lib/api/registry.ts, apps/web/src/lib/api/openapi-contract.test.ts, apps/web/src/app.css, apps/web/openapi/openapi.json]
stage: execute
estimate.cost_usd: "25.00"
estimate.gate_cycles: 3
actual.cost_usd: "4.2068"
actual.tokens: 26561401
actual.gate_cycles: 4
actual.wall_clock: 284
ratio: "0.17"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-04
updated: 2026-12-04
---

frontend-lead on POLY-108: the page, the create and list route, schemas, registry, OpenAPI file, money formatter, group-by cookie, per arch-ruling §4, §5 and DESIGN.

## Acceptance criteria

- [ ] The page matches every drawn state at desktop and phone width and qa has run it green.