---
id: POLY-251
title: Sign-in pool refuses hidden commands
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: [security]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/291
created: 2026-12-17
updated: 2026-12-26
---

From POLY-244 (seceng RP1, `process/cairn/reviews/POLY-244/security-review.md`). `packages/auth/src/routing-pool.ts` recognises BEGIN, COMMIT and ROLLBACK by the first word, so a command behind a leading comment, or after a `;`, is passed on as a plain statement. Inside our transaction it would end the request's transaction early. No user input reaches that SQL text: only the sign-in library, or an upgrade of it, could send such a command. Do it before the next upgrade of that library.

## Acceptance criteria
- [x] A transaction command behind a leading comment, or following another statement in one text, is refused with `UnsupportedTransactionControl`; each case has a test that was red first. — packages/auth/src/routing-pool.test.ts: a transaction command that is not the first word of the text is refused (POLY-251); tests/db/auth-routing-pool.test.ts: a hidden transaction command does not end the request's transaction (POLY-251)
- [x] The sign-in and second-step suites stay green. — CI on the pull request: the db and e2e jobs

## Comments

### @team-lead — 2026-12-26

Plan (`/work-issue`, POLY-280 pilot issue 3). The premise holds: `rewrite` and `refuseObjectControl` in `packages/auth/src/routing-pool.ts` test the first word of the trimmed text only.

Criteria and proof:
- A transaction command behind a leading comment, or following another statement in one text, is refused with `UnsupportedTransactionControl`. Proof: a table of hidden forms in `packages/auth/src/routing-pool.test.ts` (pure: the request client is never called), and in `tests/db/auth-routing-pool.test.ts` a hidden COMMIT that today ends the request's transaction on a real database.
- The sign-in and second-step suites stay green. Proof: CI's db and e2e jobs.

Decisions:
- The check reads the raw text and refuses on doubt; it does not parse SQL. A parser that disagrees with the server about one string escape can be led past a command, and a refusal is the safe direction. The cost: a text that holds `;` and then, at a place that looks like a statement start, a transaction word is refused even when that sits inside a string literal. The sign-in library sends values as parameters, so no such text exists today.
- Comments are read exactly up to the first quote, which is all a transaction command needs: no quote can come before its keywords. That closes the form split by a comment too (`SET /* */ TRANSACTION`), which the issue does not name.
- Savepoint commands are held to the same rule as transaction commands: behind a comment or after another statement they are refused.
- The query-config object path gets the same check.
- Not in scope: the plain pool outside a transaction of ours (no transaction to end); a procedure or DO block that commits (Postgres refuses that inside a transaction block).

Files: `packages/auth/src/routing-pool.ts`, its unit test, `tests/db/auth-routing-pool.test.ts`, SECURITY (the grammar's wording). Expected risk: high (auth): a fresh reviewer on Fable, and the Principal's merge word.
Estimate: 60 minutes, about $10.

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/291. Closes when it merges. Two reviewer reads on Fable, no blocking finding; thirteen planted faults caught (`reviews/POLY-251/`).

### @team-lead — 2026-12-26

CI run 1 on PR #291 (`50ccec038`) red: one test in `tests/db/identity-marker.test.ts` expected the driver's 42601 for a text the pool now refuses first. Expectation fixed, no code change. Cause: I ran only the pool's own database file before the PR. New Gotchas line in the testing skill (first miss of this kind).

### @team-lead — 2026-12-26

Pilot record (POLY-280, issue 3). Started 2026-12-26 22:36Z, PR #291 open 22:54Z (18 min), merged 23:59Z as b1fb3517c on the Principal's word (`high`); main build green. 10 commits, 3 CI runs (1 red, 1 cancelled), 2 reviewer reads on Fable (no blocking finding, 8 notes), 13 planted faults, $10.79. The Principal was asked once: the merge. Not read on staging.
