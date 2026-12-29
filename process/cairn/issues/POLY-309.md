---
id: POLY-309
title: sql.ts helper comment: role read form
status: backlog
milestone: POLY-S
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-29
updated: 2026-12-29
---

tests/db/helpers/sql.ts line 7 prescribes `SET ROLE r; SELECT ...; RESET ROLE` in one call. The worker returns the last statement's rows (sql-worker.mjs:21), so that form returns RESET's zero rows. The testing skill now says: read last in its call, RESET ROLE in a finally. Found by the POLY-308 reviewer.

## Acceptance criteria

- [ ] The comment in tests/db/helpers/sql.ts states the form the testing skill states.