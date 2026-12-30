---
id: POLY-313
title: Account names refuse more invisible characters
status: done
milestone: null
parent: null
blocked_by: []
assignee: team-lead
labels: [ledger]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/316
created: 2026-12-30
updated: 2026-12-30
---

From POLY-245 (POLY-190 advice A4). The account-name rule of migration `0063` refuses control characters, the soft hyphen, the bidirectional controls and five zero-width characters. Other characters that draw nothing are still accepted, so two accounts can be given names that look the same: U+034F, U+2061 to U+2064, U+3164, U+FFA0, U+115F, U+1160, U+17B4, U+17B5, U+FE00 to U+FE0F, U+E0000 to U+E007F.

This is the first issue worked with the `architecture` skill loaded (POLY-311), which is the use POLY-282 is owed.

## Acceptance criteria
- [x] The database refuses an account name holding any character of the list above, on insert and on rename, and still accepts an ordinary name beside each refusal. — tests/db/account-name-invisible.test.ts: "POLY-313 in the database: the wider class" (U+FE0F by the Principal's E: refused except after a text-default symbol or in a keycap)
- [x] The app's own check refuses the same set with its existing error, so the screen never shows a bare database error. — tests/db/account-name-invisible.test.ts: "POLY-313 in the route and the package"; packages/ledger/src/account-name.test.ts
- [x] The migration fails with a count when an existing account name holds one of the characters, and passes on a clean database. — tests/db/account-name-invisible.test.ts: "POLY-313: migration 0072 over a stored name"
- [x] Every other place that repeats the account-name character set is found by a search and either changed or named with the reason it differs. — the criterion 4 comment on this issue; tests/layers/poly-313-name-rule-copies.test.ts: "the copies of the rule are one rule"
- [x] The architecture skill's rules used are named on the issue, with any rule that was missing or wrong. — the criterion 5 comment on this issue; the gotchas added to .claude/skills/architecture/SKILL.md and .claude/skills/testing/SKILL.md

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

### @team-lead — 2026-12-30

Criterion 4: every place that writes out a set of refused characters, found by `grep -rnE 'u202a|u202A|u200b|\\p\{Cc\}' packages apps/web/src tests --include=*.ts --include=*.sql` and read one by one.

Changed, and pinned equal by `packages/ledger/src/account-name.test.ts` ("the copies of the rule are one rule"):
- `packages/db/migrations/0072_account_name_invisibles.sql`: the CHECK and the count.
- `packages/ledger/src/chart.ts`: `NAME_CONTROLS`, `NAME_BARE_MARK` (account create and rename).
- `apps/web/src/lib/api/schemas.ts`: `custodialText` (a custodial account's name and institution; the sub-account names are built from them).
- `packages/import/src/link.ts`: `INSTITUTION_REFUSED`, `INSTITUTION_BARE_MARK` (a provider's institution is stripped to what `custodialText` accepts).

Left as they are, with the reason:
- `provider_account_institution_name_check` (0064): narrower than the strip above it. The strip is the writer; the CHECK is the floor for another writer. Widening it is a second constraint swap with its own count, and the value never becomes an account name without passing `custodialText`.
- `TEXT_CONTROLS` (`packages/db/src/schema/ledger.ts:11`) and `BANK_TEXT_CONTROLS` (`schema/import.ts:13`), the provider category checks of 0049 and 0066, `packages/import/src/text.ts`: descriptions, memos and bank category text. They are shown as text beside an account, never as an account's name, and the look-alike this issue closes is between two accounts.
- The name strips in the mail and notice functions (0043, 0044, 0069 to 0071): they strip entity and person names for display. Widening the exporter-name strip is its own item on POLY-245.
- Entity names and person names: not account names; not in this issue.

Criterion 5: the architecture skill on its first use.
- Used, and held: "the latest body" search, applied to the constraint (0063 is the latest; no later migration names it). "A data step": no row is written, so no deferred event; said in the migration's header. "Work every CHECK by hand with NULL": `name` is NOT NULL, said in the header. The checklist's question 2 (count as the owner with FORCE off, bracketed) shaped the count block.
- Missing: nothing in the skill says a rule that also lives in app code must be found in every copy. The plan listed two copies; the reviewers found a third (`link.ts`). Added to the skill's Gotchas with this issue.
- Missing: a migration test that expects a raised message must match a value in it. `migrate` prints the failed statement's own text, placeholder included, so a bare match passes with the guard gone (a plant survived on this). Added to the testing skill's Gotchas.
- Wrong: none found.

Review notes not taken, with the reason:
- A name holding one of these characters stored between this merge and the deploy stops the migration with a count. Same shape as 0063. Staging is read for such names before the merge is asked.
- During a rollout, an old app copy with the new constraint answers 500 for such a name until the new image serves. The window is one deploy; the migrator and the app ship in one image.
- `createCustodialAccount` checks length only; the route schema holds the character rule on that path. Unchanged by this issue; the CHECK is the floor.
- Still possible look-alikes, told to the Principal: a font that draws a plain symbol and its emoji form alike; non-ASCII spaces; the joiners, which the security document keeps allowed.

### @team-lead — 2026-12-30

Second reads (ceba5d42c..86779e122): no blocking finding from either reviewer. Corrections and records:

- The copies test is `tests/layers/poly-313-name-rule-copies.test.ts` (a package test may not read outside its package). The criterion 4 comment above names its first home; SECURITY now names the right path.
- The eight ranges beyond the issue's list (U+180B to U+180D and U+180F, U+206A to U+206F, U+2800, U+FFF9 to U+FFFB, U+1BCA0 to U+1BCA3, U+1D173 to U+1D17A, U+E0100 to U+E01EF) were added by team-lead on the security reviewer's first-read note, not by a ruling. Cost, to be told to the Principal with the merge question: U+E0100 to U+E01EF and U+180B to U+180D select a glyph variant, so an account name written with an ideographic variant (some Japanese name characters) or a Mongolian variant is refused `bad_name`. Kept because the variant and the plain character are near twins; U+FE00 to U+FE0E, on the issue's own list, has the same cost.
- The emoji-property test follows the Unicode version of the Node that runs it (18 today). A newer Unicode that reclassifies a listed symbol turns it red, which is the prompt to regenerate the list.
- The route cases are a sample (four of the class and every mark case); each member of the class is proven in the package test and the copies test holds the other copies to it.
- The count now also stops on U+FE0F after an emoji that draws as one, which pasted text can carry. Staging is read for such names before the merge is asked.

### @team-lead — 2026-12-30

PR opened: https://github.com/richmosko/polycarpic/pull/316. Closes when it merges. Capture: one gotcha each to the architecture and testing skills (commit 38914501c).
