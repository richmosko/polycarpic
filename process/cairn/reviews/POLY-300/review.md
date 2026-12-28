# POLY-300 review

Risk script: `high`, surface ledger (and, from the second commit of fixes, a path under `docs/SECURITY/`). Two reviewers, each a `Plan` agent started with `model: "fable"`, neither shown the other's answer: the general one briefed from `risk-review`'s `assets/reviewer-brief.md`, the security one from `security-read`'s `assets/security-brief.md`.

## Reviewed shas

- general: `bc6228911`
- security: `bc6228911`
- blocking open: none

## General reviewer

Four reads (`9a0638846..0988738f8`, then `..32ff4d87b`, `..3fcd5a578`, `..636c032e1`). No blocking finding in any.

| Finding | Outcome |
|---|---|
| NOTE. No test proved a call site still stops on a bad text: `units(x)` could become `unitsOrNull(x) ?? 0n` | Fixed: the test refuses `unitsOrNull` outside `pair.ts`; planted |
| NOTE. The no-second-reader check looked for two tokens only | Fixed: also `Number(`, `parseFloat`, `parseInt`; planted with a float comparison |
| NOTE. One plant broke two assertions at once | Fixed: one plant per assertion, each matched on its own label |
| NOTE. No line-break case in the bad texts | Fixed: three cases; planted with the `m` flag |
| NOTE. The module called itself "the one reader" while sum readers remain | Fixed in the comment; the remaining readers are listed on POLY-245 |
| NOTE. The pairing no longer coerces a non-string | Nothing owed: both callers pass text |
| NOTE. Doubled blank lines, and the pairing's doc comment left above another function | Fixed |
| NOTE. C-92 "Tested by" did not name `units.test.ts`; then its gloss said more than the test proves | Fixed, twice |
| NOTE. The call-site guard is a check of source text: `try { units(x) } catch { 0n }` passes it, and an honest later `Number(` in those files turns it red | Left. Both columns are `numeric(20,4)` with a not-NaN check, so no test through the database can hand a call site a bad text. The reviewer accepted the reason |

## Security reviewer

Four reads of the same ranges, against SECURITY 1.81.0 and then 1.82.0. No blocking finding in any. C-92 and C-22 found kept; no accepted risk names what the change touches; the thrown message carries no amount.

| Finding | Outcome |
|---|---|
| NOTE. C-92 "Lives at" did not name `units.ts` | Fixed: SECURITY 1.82.0 |
| NOTE. The no-second-reader check covers four named files | Partly fixed (wider tokens); the sum readers are left, on POLY-245 |
| NOTE. C-92 "Tested by" did not name `units.test.ts`; its gloss then overstated | Fixed |

## Not checked

Neither reviewer ran anything. Not traced: that an uncaught error reaches the user as a 500 with no message; the ungroup and combine routes' catch blocks; the callers in `packages/posting`.

## Evidence

- Red first: `e6dace4e9` (the module did not exist). One later commit, `a630d69ee`, was red by my own too-wide check and was fixed in the next; it was never pushed alone.
- `packages/ledger`: 177 tests. Database files for corrections, ungroup and combine: 66 tests, unchanged.
- `plants.json`: 13 of 13 caught on `3fcd5a578`; the commit after it changes one doc sentence.
- `pnpm pre-pr` green on `636c032e1`.

## The backend skill, first use

Read before the plan (from the unmerged POLY-299 branch). One line applied and saved a step: a state the database refuses is not a fixture, so no test tried to store a bad amount. The refusal-code list and the guard rules did not apply: this change adds no code and no guard that compares a request with stored rows.

## Fifth reads: `636c032e1..bc6228911`

The merge of `main` (`0d376464b`, PRs #301 and #302). General and security: no blocking finding. The merge brings no file under `packages/` or `docs/`; the ledger files and SECURITY at the head equal those read at `636c032e1`. Not checked: `db_gate.py` and the two skills as code; nothing was run by either reviewer.
