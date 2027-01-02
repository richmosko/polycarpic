---
id: POLY-309
title: sql.ts helper comment: role read form
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/328
created: 2026-12-29
updated: 2027-01-01
---

tests/db/helpers/sql.ts line 7 prescribes `SET ROLE r; SELECT ...; RESET ROLE` in one call. The worker returns the last statement's rows (sql-worker.mjs:21), so that form returns RESET's zero rows. The testing skill now says: read last in its call, RESET ROLE in a finally. Found by the POLY-308 reviewer.

## Acceptance criteria

- [x] The comment in tests/db/helpers/sql.ts states the form the testing skill states. — tests/db/helpers/sql.ts: lines 6 to 10, read beside `.claude/skills/testing/SKILL.md` (no test can prove a comment)

## Comments

### @team-lead — 2027-01-01

Plan.

Premise checked: `tests/db/helpers/sql.ts` line 7 still prescribes `SET ROLE r; SELECT ...; RESET ROLE` in one call, and the worker returns the last statement's rows, so that form returns RESET's none.

Criterion and proof: the comment states the testing skill's form (the read last in its call, RESET ROLE in a finally; writes whose rows are not read may use BEGIN; SET LOCAL ROLE; COMMIT). A comment has no test; the proof is the text read beside the skill's line, by the reviewer too.

Files: `tests/db/helpers/sql.ts` (comment lines only). Expected risk: reviewed (tests). No planted fault: no guard is added or moved.
Estimate: 15 minutes, about $3.

### @team-lead — 2027-01-01

PR opened: https://github.com/richmosko/polycarpic/pull/328. Closes when it merges. Review: one read, no blocking finding, two notes (one filed on POLY-320), nothing open at 7a362afef4a1.
