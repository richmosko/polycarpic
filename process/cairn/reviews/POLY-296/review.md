# POLY-296 review

Risk script: `high`, surface gate (`.claude/`, `tests/workflow/`). No security surface, so one reviewer: a `Plan` agent started with `model: "fable"`, briefed from `risk-review`'s `assets/reviewer-brief.md` only.

## Reviewed shas

- general: `76d6a2af38b3b7db2baf2c5fb6509278a573d411`
- blocking open: none

## First read: `5944323ee..aeefe20ac`

| Finding | Outcome |
|---|---|
| BLOCKING. `needs_security` split a risk line on every tab and wanted exactly three parts, so a security-surface path with a tab in its name called for no security read and the gate printed `ask` | Fixed: split on the first two tabs; a line with fewer than three fields calls for the security read. Test; two plants |
| NOTE. Any number of `- **Next:**` lines passed on a low merge, each free text printed into every session | Fixed: more than one is refused. Test; planted. Free text inside the one closing line and the one Next line cannot be closed by a script |
| NOTE. `gh pr merge` was not pinned to the head the gate read | Fixed: step 6 merges with `--match-head-commit <the head the gate printed>`, and the gate prints the full head. `gh pr merge --help` lists the flag |
| NOTE. A read goes stale when `main` is merged into the branch after it, unless all `main` brought in is low | Left, fail-closed, as the prose rule was. Said in the script's docstring and in step 6. No fixture has a merge commit |
| NOTE. The front-matter restriction had no test of its own | Fixed: a `status: done` line in the body with another status in the front matter is refused. Planted as the reviewer gave it; caught |
| NOTE. Four guards with no isolating test: the shape of the checks answer, two `pr:` lines, zero or two `## Active Feature` headings, the `git fetch` | Fixed: one test and one plant each. The fetch test moves origin's branch behind the local tracking ref |
| NOTE. `url` was asked of gh and never used; the issue's `pr:` matched by its ending only | Fixed: the issue's `pr:` must equal the pull request's own address. Test; planted |

Found by the author's own plants before the first read: "text after a sha is ignored" survived, because the test's extra line named the general reviewer a second time and the twice-named refusal stood in for it. The case got a test of its own. A repository guard (`test_cairn_test_boundary.py`) flagged the new test file for naming STATE and tracker paths beside the repository root; it is listed there as fixture-only.

## Second read: `aeefe20ac..98c7c45b5`

No blocking finding. The first read's blocking finding is closed, and each answered note was found answered with a test.

| Finding | Outcome |
|---|---|
| NOTE. In the docstring the new stale-read bullet sat between "`risk.py` ran" and "unless it answered low", so "it" read against the wrong bullet | Fixed in `76d6a2af3`: the sentence sits under the review fact |
| NOTE. The merge-of-`main` case is documented and still untested | Left, as above |

## Third read: `98c7c45b5..76d6a2af3`

No blocking finding. Only the docstring changed.

## Changed expectations

Two older text pins follow the new step 6: `test_poly277_pilot_skill_text.py` (the merge rule's wording) and `test_poly293_security_reviewer.py` (the stale-read sentence). What they pinned as prose is now the script's, held by `test_poly296_merge_gate.py`.

## Not checked

The reviewer ran nothing. Real `gh` behaviour was checked by the author only as far as: the `--match-head-commit` flag exists, and `gh pr checks 297 --json name,bucket` answers the buckets `pass` and `skipping` with exit 0. That the flag refuses a moved head, and gh's exit codes for a red or running check, were not exercised.

## Evidence

`tests/workflow/test_poly296_merge_gate.py`: 57 tests. `plants.json`: 51 of 51 caught. `pnpm pre-pr` green on `98c7c45b5`.
