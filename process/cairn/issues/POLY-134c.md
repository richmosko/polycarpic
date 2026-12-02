---
id: POLY-134c
title: Follow-ups: lint, scan, mail filter
status: in-progress
milestone: POLY-M1
parent: POLY-134
blocked_by: []
assignee: backend-lead
paths: [scripts/layers/**, tests/layers/**, eslint.config.js, packages/db/src/migrations-check.ts, packages/db/src/migrations-check.test.ts, packages/mail/src/templates.ts, packages/mail/src/mail.test.ts, process/cairn/issues/POLY-134c.md]
stage: execute
estimate.cost_usd: "8.00"
estimate.gate_cycles: 2
labels: []
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Inventory rows B1, B5 and B7: the HTML-injection lint forms, the migration scan's `EXECUTE` rule (after the architect confirms it), and the dotted-quad mail filter.

## Acceptance criteria

- [ ] B1: each refused form has a fail fixture shown red before the rule; the pass fixtures pass.
- [ ] B5: each refused `EXECUTE` form passed the scan before the change and is refused after; the literal form passes.
- [ ] B7: the three dotted quads are left out and the three version-like names are kept.