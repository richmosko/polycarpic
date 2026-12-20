---
id: POLY-251
title: Sign-in pool refuses hidden commands
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: [security]
priority: P3
pr: null
created: 2026-12-17
updated: 2026-12-20
---

From POLY-244 (seceng RP1, `process/cairn/reviews/POLY-244/security-review.md`). `packages/auth/src/routing-pool.ts` recognises BEGIN, COMMIT and ROLLBACK by the first word, so a command behind a leading comment, or after a `;`, is passed on as a plain statement. Inside our transaction it would end the request's transaction early. No user input reaches that SQL text: only the sign-in library, or an upgrade of it, could send such a command. Do it before the next upgrade of that library.

## Acceptance criteria
- [ ] A transaction command behind a leading comment, or following another statement in one text, is refused with `UnsupportedTransactionControl`; each case has a test that was red first.
- [ ] The sign-in and second-step suites stay green.
