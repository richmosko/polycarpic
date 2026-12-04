---
id: POLY-188
title: Layer lint follow-ups 2
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: backend-lead
labels: []
priority: P3
pr: null
created: 2026-12-03
updated: 2026-12-03
---

Lint items left open by the POLY-131 security review (`process/cairn/reviews/POLY-131/security-review.md`). Each is a second layer: control C-87 already denies `DO` blocks and plpgsql to every runtime database role.

## Acceptance criteria

- [ ] F8: the session-SET lint refuses, in both modes, a plpgsql `EXECUTE` whose argument is not one plain string literal (`EXECUTE format(...)`, a string concatenated inside the SQL, a parenthesised string), as the migration file check's `dynamic-execute` already does. Needs seceng's ruling that no legitimate code is refused.
- [ ] F3: decide whether mode `all` should fold a statement split across string literals joined by `+` (mode `sql` already does), or keep it as the stated limit recorded in SECURITY section 4.3.
- [ ] L-2 pin: a test runs a real `pg.Pool` over a stub connection (no database) and shows that `release(err)` drops `totalCount` and ends the client, so a pg-pool upgrade that changed this is caught (seceng, POLY-131 L2-3).
