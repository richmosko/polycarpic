# POLY-293 review

Risk script: `high`, surface gate (the review rules themselves). No path on the six security surfaces, so one reviewer: a `Plan` agent started with `model: "fable"`, briefed from `assets/reviewer-brief.md` only.

## First read: `640118ebe..92bd8567f`

| Finding | Outcome |
|---|---|
| BLOCKING. After a fix only "the reviewer" rereads; with two reviewers the security read can stand at an old sha while the merge question reports it clean | Fixed in `7602685f2`: every reviewer that read the change reads the fix, and a read counts at the merge question only when its sha is the head or the risk script calls everything since `low`. Held by a test; two plants |
| NOTE. "On the same model" is by reference; a change first read as `reviewed` and later `high` could put the security reviewer on the session's model | Fixed: the sentence says Fable outright, whatever the session or an earlier reviewer ran on |
| NOTE. `docs/SECURITY/` classifies as gate, so a change to SECURITY alone gets no security reviewer | Fixed: the rule also fires when the answer lists a path under `docs/SECURITY/`. This is wider than the decision's six surfaces; told to the Principal at the merge question |
| NOTE. The agent file's rule that a new R- row's rationale holds the Principal's own reason is dropped | Fixed: a new or changed R-n row in the range is always a finding, and the author is asked where the acceptance is recorded |
| NOTE. "Lives at" names code only, and for 36 of 69 controls it sits lines below the id, so the grep returns a line with no C-n | Fixed: the search is an awk line that prints the control id with each hit; a test runs it on the real document |
| NOTE. Twenty control ids and two risk ids also appear in tables before their own section | Fixed: the skill says the row to read is the hit after `id="controls"` or `id="risks"` |
| NOTE. `#threats` is eight tables by area, and the skill has no search for threat rows | Fixed: the table is described as it is, and a search for the T-n rows citing a control is given |
| NOTE. `references/box.md` says three skills make up the merge gate | Fixed in two steps: the count first, the fourth name after the second read |
| NOTE. The questions test passes with three per surface | Fixed: exactly five; planted |
| NOTE. No test for the method's hard rules, the principles, "run nothing", the searches, or the `Plan` agent type | Fixed: eight sentences held, the agent-type sentence held, the search run; planted. Method steps 3, 4 and 6's wording beyond those sentences stays prose |
| NOTE. Forty files of seceng's agent memory are not carried by the skill and go when the roster retires | Not in this change. Recorded on POLY-283 as a step before the roster is retired |

Found on the way: two plants on the search test read as survivors because the test had a docstring, which replaces the test's name in verbose output. Fixed, and a Gotchas line added to the testing skill.

## Second read: `92bd8567f..a4aa5e9cd`

No blocking finding; the first read's blocking finding is closed by `7602685f2`.

| Finding | Outcome |
|---|---|
| NOTE. `box.md` says four skills and names three | Fixed: `security-read` named |
| NOTE. This record did not carry the reviewer's "Not checked" list (the first answer arrived cut off) | Fixed: below |
| NOTE. The stale-read rule sits only in `risk-review`; `/work-issue`'s `high` branch does not state it or use `--expect-head` | Fixed: the merge step states it with `--expect-head`, held by a test; planted |
| NOTE. The control search never switches off after the catalog: a "Lives at" in the CI section prints under the last control's id | Fixed: the search stops at the next section; a test compares its hits with the catalog's own lines; two plants |
| NOTE. The search test accepts any control id | Fixed: it expects C-87 and C-84 for the sign-in pool and refuses C-01; planted |

## Not checked by the reviewer

- Whether the plants were caught: it read the plant list and ran nothing. (The author ran them: 27 of 27.)
- Whether `trial.md` reports the trial agent's answer faithfully.
- Whether a session on a model other than Fable follows the rule.
- Whether a `Plan` agent loads `security-read` by name in every harness mode. (It did in the one trial.)
- The docstring line in the testing skill.

## Third read: `a4aa5e9cd..ac31bf6b5`

No blocking finding.

| Finding | Outcome |
|---|---|
| NOTE. Criterion 1 cites six tests; the class holds eight | Fixed in the commit that carries this record |
| NOTE. Criterion 2 does not name the tests that hold "read-only" and "on Fable" | Fixed in the same commit |
| NOTE. The reviewed sha was a placeholder | Fixed: below |
| NOTE. `risk-review` step 3's stale-read command lacks `--expect-head`; the merge step's has it | Kept. The merge step's wording is the stricter one and is the one read at the merge |
| NOTE. The catalog-bounds test finds the catalog's end by the same marker the search uses; a section nested inside the catalog would cut both short together | Kept. No such section exists; the test's other half (the right control for a known path) does not share the marker |

## Reviewed sha

`ac31bf6b5`. The one commit after it changes only this record and the issue file; `risk.py --base ac31bf6b5` prints `low` for it.
