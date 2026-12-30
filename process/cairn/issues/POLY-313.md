---
id: POLY-313
title: Account names refuse more invisible characters
status: in-progress
milestone: null
parent: null
blocked_by: []
assignee: team-lead
labels: [ledger]
priority: P3
pr: null
created: 2026-12-30
updated: 2026-12-30
---

From POLY-245 (POLY-190 advice A4). The account-name rule of migration `0063` refuses control characters, the soft hyphen, the bidirectional controls and five zero-width characters. Other characters that draw nothing are still accepted, so two accounts can be given names that look the same: U+034F, U+2061 to U+2064, U+3164, U+FFA0, U+115F, U+1160, U+17B4, U+17B5, U+FE00 to U+FE0F, U+E0000 to U+E007F.

This is the first issue worked with the `architecture` skill loaded (POLY-311), which is the use POLY-282 is owed.

## Acceptance criteria
- [ ] The database refuses an account name holding any character of the list above, on insert and on rename, and still accepts an ordinary name beside each refusal.
- [ ] The app's own check refuses the same set with its existing error, so the screen never shows a bare database error.
- [ ] The migration fails with a count when an existing account name holds one of the characters, and passes on a clean database.
- [ ] Every other place that repeats the account-name character set is found by a search and either changed or named with the reason it differs.
- [ ] The architecture skill's rules used are named on the issue, with any rule that was missing or wrong.

## Comments

### @team-lead — 2026-12-30

Plan. Skills loaded: work-issue, architecture, testing.

Premise checked against the tree: the latest `ledger_account_name_text_check` is in `0063_drill_and_db_rules.sql:406` (no later migration names it); the app's copy is `NAME_CONTROLS` in `packages/ledger/src/chart.ts:22`. Neither holds the listed characters.

Criteria and proof:
1. Database refuses each listed character on insert and rename, ordinary name accepted beside it: a new `tests/db` migration test, one case per range, error code 23514 and the constraint name.
2. The app's check refuses the same set with `bad_name`: `packages/ledger` unit test, one case per range.
3. Migration fails with a count on a stored bad name: the migration test plants a row before 0072 and expects the count message; clean database passes.
4. Other copies of the set found by search and listed: provider category checks (0066), institution name (0064), the mail strip, `packages/import/src/text.ts`.
5. Skill rules used, and gaps, in a closing comment.

Files: `packages/db/migrations/0072_*.sql` with snapshot and journal, `packages/db/src/schema/ledger.ts`, `packages/ledger/src/chart.ts`, tests, `DB_AREAS`.

Expected risk: high (a migration). One reviewer on Fable, then the Principal's word.

Decisions:
- Same shape as 0063: drop, add NOT VALID, count with FORCE off as the owner, VALIDATE, FORCE on. No row is written, so no deferred trigger event is queued.
- U+E0000 to U+E007F is written `\U000E0000-\U000E007F` in the PostgreSQL class.
- Open, for the Principal: U+FE0F is the emoji presentation mark that phone keyboards add to many emoji. Refusing all of U+FE00 to U+FE0F refuses those emoji in account names.

Estimate: 90 minutes, about $25.

### @team-lead — 2026-12-30

Principal's decision, 2026-12-30 (option E), on U+FE0F in account names: "E". The mark is allowed only after a symbol that changes appearance with it (an emoji whose default drawing is the plain symbol, such as U+2708 or U+2764) and inside a keycap. It is refused everywhere else, including after an emoji that already draws as an emoji (U+1F3E6), so a name has no identical twin that differs by the mark. This replaces criterion 1's "U+FE00 to U+FE0F" for U+FE0F alone; U+FE00 to U+FE0E are refused everywhere. Known remainder, told to the Principal: on a device whose font draws the plain symbol and the emoji the same, the two could pass as twins.
