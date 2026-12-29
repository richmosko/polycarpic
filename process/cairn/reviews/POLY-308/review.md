# POLY-308 review

Risk script: `high`, surface gate (CLAUDE.md and two skill files). One reviewer, a `Plan` agent started with `model: "fable"`. Prose only; no test was run by the reviewer.

## Reviewed shas

- general: `3786a3dfa`
- blocking open: none

## General reviewer

| Finding | Outcome |
|---|---|
| BLOCKING. The role gotcha prescribed `BEGIN; SET LOCAL ROLE …; COMMIT;` for every case. The helper returns the last statement's rows, so a role-scoped read in that form returns COMMIT's zero rows and a "sees 0 rows" test passes blind; it also banned the form `helpers/sql.ts` prescribes | Fixed: the line names the helper, puts a read last in its call with the role ended in a `finally`, and keeps the transaction form for writes whose rows are not read |
| NOTE. "Share one connection" is true only of `helpers/sql.ts` `must` | Fixed: both helpers named |
| NOTE. "About nine files" has no source in the tree, and no command was given | Fixed: "a few files at a time (the same command with file paths)" |
| NOTE. CLAUDE.md does not say whether reading a skill file by path counts as invoking | Left: the line is the Principal's wording; the lead's reading (it counts) is in its own memory, not a rule |
| NOTE. A statement failing between BEGIN and COMMIT leaves the shared session in an aborted transaction (inferred, not run) | Left: the test fails loudly at its next statement; it does not pass blind |
| NOTE (reread). `tests/db/helpers/sql.ts` line 7 still prescribes the one-call read form, which returns RESET's zero rows | Filed as POLY-309 |
| NOTE (reread). The second criterion of the issue was reworded in `3786a3dfa` to fit the fix | Recorded here: the criterion first named only SET LOCAL ROLE, which the blocking finding showed to be wrong for reads |

Two reads: `61d0e6880..022fd2ba9` (one blocking), `..3786a3dfa` (none).

Not checked: nothing run; ids on unmerged branches; WORKFLOW.md.
