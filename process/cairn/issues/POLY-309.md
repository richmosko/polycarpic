---
id: POLY-309
title: sql.ts helper comment: role read form
status: in-progress
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: null
created: 2026-12-29
updated: 2027-01-01
---

tests/db/helpers/sql.ts line 7 prescribes `SET ROLE r; SELECT ...; RESET ROLE` in one call. The worker returns the last statement's rows (sql-worker.mjs:21), so that form returns RESET's zero rows. The testing skill now says: read last in its call, RESET ROLE in a finally. Found by the POLY-308 reviewer.

## Acceptance criteria

- [ ] The comment in tests/db/helpers/sql.ts states the form the testing skill states.

## Comments

### @team-lead — 2027-01-01

Plan.

Premise checked: `tests/db/helpers/sql.ts` line 7 still prescribes `SET ROLE r; SELECT ...; RESET ROLE` in one call, and the worker returns the last statement's rows, so that form returns RESET's none.

Criterion and proof: the comment states the testing skill's form (the read last in its call, RESET ROLE in a finally; writes whose rows are not read may use BEGIN; SET LOCAL ROLE; COMMIT). A comment has no test; the proof is the text read beside the skill's line, by the reviewer too.

Files: `tests/db/helpers/sql.ts` (comment lines only). Expected risk: reviewed (tests). No planted fault: no guard is added or moved.
Estimate: 15 minutes, about $3.
