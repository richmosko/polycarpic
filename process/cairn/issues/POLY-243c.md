---
id: POLY-243c
title: Five top levels: security ruling
status: done
milestone: POLY-M2c
parent: POLY-243
blocked_by: []
assignee: seceng
paths: [tests/**, docs/SECURITY/**, process/cairn/reviews/POLY-243/**, process/cairn/issues/POLY-243.md, process/cairn/issues/POLY-243c.md]
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/267
created: 2026-12-19
updated: 2026-12-20
---

Sub-issue of POLY-243 for seceng: the security ruling on the migration's trigger windows, the audit event and the postability fault, then the review at Validate.

## Acceptance criteria

- [ ] 

## Comments

### @team-lead — 2026-12-19

Sub-issue of POLY-243 for seceng: rule on how the migration gets past the two ALWAYS triggers (disable inside the transaction, or a lasting migrator-only branch), on the audit event for system rows, and set the conditions the build and tests must meet.
