---
id: POLY-226a
title: Dashboard rows: the read
status: in-progress
milestone: POLY-M2d
parent: POLY-226
blocked_by: []
assignee: backend-lead
paths: [packages/ledger/**, packages/import/**, packages/posting/**, apps/web/src/lib/server/**, apps/web/src/routes/**, docs/ARCH/**, tests/**, layers.json, eslint.config.js, process/cairn/reviews/POLY-226/**, process/cairn/issues/POLY-226.md]
labels: [dashboard]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-16
---

The dashboard read gains each row's balance series over the chosen range and the time its account was last fed.

## Acceptance criteria
- [ ] The part of POLY-226 named above is done, with the tests that prove it green on the pushed sha.