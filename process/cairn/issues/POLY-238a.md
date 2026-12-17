---
id: POLY-238a
title: Page reads: the build
status: done
milestone: POLY-M2c
parent: POLY-238
blocked_by: []
assignee: backend-lead
paths: [packages/**, apps/web/**, docs/ARCH/**, package.json, pnpm-lock.yaml, scripts/layers/**, tests/**, layers.json, eslint.config.js, infra/ci/**, process/cairn/reviews/POLY-238/**, process/cairn/issues/POLY-238.md]
labels: [security]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/257
created: 2026-12-16
updated: 2026-12-16
---

Every read behind the Dashboard, General Ledger and Transactions pages filters each table by entity and runs with whole-table scans and query compiling off, for its own transaction only.

## Acceptance criteria
- [x] The build items of the lead's plan on POLY-238 are done, with the tests that prove them green on the pushed sha. (aaaceca70; process/cairn/reviews/POLY-238/validation.md)
