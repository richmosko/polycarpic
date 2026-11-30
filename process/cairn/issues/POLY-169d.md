---
id: POLY-169d
title: Passkey: failing tests
status: done
milestone: POLY-M1
parent: POLY-169
blocked_by: []
assignee: qa-engineer
paths: [process/cairn/issues/POLY-169.md, process/cairn/issues/POLY-169d.md, process/cairn/reviews/POLY-169/**, tests/db/**, tests/infra/deploy-real/**, packages/auth/src/options.test.ts, packages/auth/src/route-policy-shape.test.ts, packages/auth/src/hash-limit.test.ts, packages/config/src/log.test.ts, packages/config/src/log-seceng.test.ts, packages/mail/src/mail.test.ts, apps/worker/src/jobs/jobs.test.ts, apps/web/src/auth-pages-137.test.ts, apps/web/src/keepalive-source.test.ts, apps/web/src/vocabulary-source.test.ts, apps/web/playwright.config.ts, apps/web/tests/e2e/**, tests/infra/ops/test_cli.py]
stage: execute
estimate.cost_usd: "30.00"
estimate.gate_cycles: 4
actual.cost_usd: "29.4979"
actual.tokens: 178373935
actual.gate_cycles: 13
actual.wall_clock: 230
ratio: "0.98"
labels: [auth, security, bloat]
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-30
---

The failing tests of ruling R3, database and unit first, the browser tests after the design gate; then the verdict.