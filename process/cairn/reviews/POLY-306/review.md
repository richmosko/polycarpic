# POLY-306 review

Risk script: `high`, surface gate (`.claude/` and `tests/workflow/`). One reviewer, a `Plan` agent started with `model: "fable"`. No security reviewer: the change names none of auth, tenancy, ledger, migrations, secrets or imports, and no path under `docs/SECURITY/`.

## Reviewed shas

- general: `bb5fbcacb`
- blocking open: none

## General reviewer

Two reads: `930e5d3ed..e275196c2`, `..bb5fbcacb`.

| Finding | Outcome |
|---|---|
| BLOCKING. The `pnpm exec tsc` line cited POLY-304, which holds no record of it | Fixed in `bb5fbcacb`: the failure is recorded in a comment on POLY-306 and cited there. The record is the author's own, from this session |
| NOTE. The citation test accepted any issue id | Fixed: every cited id must have a file under `process/cairn/` |
| NOTE. The lead sentence held an uncited rule | Fixed: removed. The test for it is a three-word list on the lead paragraph only |
| NOTE. The five (file, word) pairs are written in the test, not read from the skill | Partly: the test now requires both in the skill and the word in the file. A name the skill newly cites is not covered |
| NOTE. The server-zone rule's source said it was not checked against the code | Fixed: the line is dropped |
| NOTE. The POLY-226 failure is in the teammate's memory note only | Left: the note names the issue and the tests that went red |
| NOTE. A comment copied from the backend test | Left |

## Not checked by the reviewer

No test or plant was run. `tsc` was not run to confirm the recorded gap.

## Author's notes

- The tests were written with the text: the text is the change. No planted fault was run; the citation and tracker checks were not shown red.
- Sources: the frontend and design teammates' memory notes that name an issue, and POLY-304's review. Each mechanism was grepped in the tree first; about fifteen were confirmed again by the reviewer.
- `pnpm pre-pr` green on `e275196c2` and `bb5fbcacb`.
