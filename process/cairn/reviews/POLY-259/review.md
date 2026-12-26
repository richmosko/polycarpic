# POLY-259: review

Two reads, each by a fresh `Plan` agent briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`, which ran nothing.

## Second read: `c37995515..aa68e1248` (the function, migration 0068)

Surfaces: migrations, ledger, gate, box, tests, unlisted.

### Blocking

None.

### Notes

| Note | Outcome |
|---|---|
| `packages/ledger/src/chart.ts`: the clause offering the template's treatments has no test of its own; on a fresh chart the in-use clause gives the same list | Fixed: a test removes the one account carrying a treatment and expects it still offered. Planted: caught (`plants.md`) |
| The function is not option A as the issue worded it (two arguments, no member check), and the range held no record of the decision or of a seceng read | For the Principal, with the merge question. The decision and the reason for the shape are in the issue's comment of 2026-12-26. No seceng agent read it: in the pilot the fresh reviewer is the second read |
| The page filter scan cannot see what a function reads | Fixed: the page check now finds every `app.` function a listed page statement calls and requires a named entry with what it reads (`CALLS`, three entries), with a stale-entry check |
| SECURITY's "no page read goes over the entity's own rows once per outer row" against the new `EXISTS` per treatment | Fixed in the code: the treatments in use are read once (`used`), then joined |
| ARCH named Edit account, which does not read the list | Fixed: Add account and the treatments list under the chart |
| Stale test comments naming the base template's clause | Fixed |

### Not checked by the reviewer

Any run. The statement's plan. Whether an older image's migrator meets 0068 (migrations question 7).

## Second read, the fixes: `aa68e1248..2c5249d81`

No blocking finding. Found sound: the in-use codes are read once under their own entity filter; the new test can pass only through the template clause; no test was weakened.

| Note | Outcome |
|---|---|
| The call check covers only the functions listed in `PAGE_READS`; a definer called from an unlisted function in the same files passes. An entry is prose, so a function whose body is later replaced keeps its entry | Kept: the call check has the scope of the table check it sits beside, and a replaced function body is a migration, which the risk script sends to review |
| C-97 did not name the new call check; STATE still read "Held"; no seceng read exists | SECURITY names the check; STATE changes in the closing commit; the last is for the Principal |
| Not checked: whether an older image's migrator meets 0068 | 0068 adds one function and changes no table, grant or policy; the image before it never calls the function |

## First read: `a81f4fb2e..4282b5cb8` (the lists, before the function)

No blocking finding. Its notes on the Quick category test went with POLY-263 (`reviews/POLY-263/review.md`). Two notes stay with this issue:

| Note | Outcome |
|---|---|
| An entity whose type has no template (a user's own type) gets every treatment; no test covered that branch | Covered since: `a user's own type answers as an unknown id does`, and the empty-array test |
| The treatments list under the chart (CategoriesView) shows only the treatments that fit, a visible change beyond Add account | Kept on purpose: it is the same list. Told to the Principal with the merge question |
