---
id: POLY-169d
title: Passkey: failing tests
status: in-progress
milestone: POLY-M1
parent: POLY-169
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/issues/POLY-169.md, process/cairn/issues/POLY-169d.md, process/cairn/reviews/POLY-169/**, tests/db/second-step-gates.test.ts, tests/db/last-method-guard.test.ts, tests/db/enter-session-slide.test.ts, tests/db/auth-refresh.test.ts, tests/db/auth-route-policy.test.ts, tests/db/auth-second-step.test.ts, tests/db/step-up-reauth.test.ts, tests/db/second-step-flow.test.ts, tests/db/second-step-challenge.test.ts, tests/db/second-step-reset.test.ts, tests/db/auth-service-grants.test.ts, tests/db/gate-check.test.ts, tests/db/second-step-screens.test.ts, tests/db/helpers/**, packages/auth/src/options.test.ts, packages/auth/src/route-policy-shape.test.ts, packages/auth/src/hash-limit.test.ts, apps/web/src/keepalive-source.test.ts, apps/web/tests/e2e/**, tests/infra/ops/test_cli.py]
stage: execute
estimate.cost_usd: "30.00"
estimate.gate_cycles: 4
labels: [auth, security]
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-29
---

The failing tests of ruling R3, database and unit first, the browser tests after the design gate; then the verdict.