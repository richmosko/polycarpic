# POLY-318 review

Risk: `high` (gate, box). One reviewer (Plan agent, Fable), three reads. It ran no tests and planted nothing.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `1e70c650a..ce91b8ce0efc` | 1 blocking, 6 notes |
| 2 | `ce91b8ce0efc..702bb0bfbcba` | blocking closed; 2 notes |
| 3 | `702bb0bfbcba..5c2abdc12f25` | nothing found |

| Finding | What became of it |
|---|---|
| BLOCKING: the rule that a loop rising to Full gets fresh reviewers on Fable, each reading from the base, left WORKFLOW with its test and was in no skill | Fixed in `1ef412fa2` and `702bb0bfb`: the rule is in `risk-review` step 3 with a pointer from `work-issue` step 4, pinned by `test_poly291` with two plants |
| No test isolated "tells the lead to spawn" | A test refuses any spawn or dispatch word in the three files unless negated; three plants |
| No plant for the CI gate phrase, failing steps, criterion amended, counts from source; no recorded outcomes | Plants added; output in `plants-output.txt` |
| The test-run refusal message pointed at a removed WORKFLOW section; script comments name `/finish-feature` | The message, `run_tests.py` and `test_run_record.py` repointed. Comments in other scripts under `scripts/cairn/` are a criterion on POLY-319, with the scripts that lost their callers |
| `process/TRACKER.md` still named the three deleted skills | Repointed to `/work-issue` |
| `process/STATE.md` names a driver agent | Not fixed here (the merge gate refuses a STATE change outside the Active Feature block): a criterion on POLY-319 |
| CLAUDE.md 9 bytes under its budget | Trimmed to 7,883 bytes |
| Read 2: the plant output was recorded before the rise sentence moved | All plants re-run on `e5dbe49cefc6` and re-recorded |
| Read 2: the spawn test needed an article after "spawn" | Widened, with two plants |

Plants: 27 of 27 caught on `e5dbe49cefc6` (`plants.json`, `plants-output.txt`); `5c2abdc12f25` adds only the output file.

Not checked by the reviewer: whether any suite is green; whether each plant failed on its intended assertion (judged from the test code); the pull request body. The merge gate does not check a reviewer's model, so the rise rule is prose, as it was before this issue.

No security reader: the risk script names gate and box only.

## Reviewed shas

- general: `5c2abdc12f25`
- blocking open: none
