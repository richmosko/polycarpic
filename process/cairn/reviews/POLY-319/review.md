# POLY-319 review

Risk: `high` (gate, box). One reviewer (Plan agent, Fable), three reads. It ran no tests and planted nothing. No blocking finding in any read.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `c133786f8..3da5977ed017` | nothing blocking, 7 notes |
| 2 | `3da5977ed017..c2b5f0f88a26` | nothing blocking, 3 notes |
| 3 | `c2b5f0f88a26..c4fef4a030cc` | nothing blocking, 2 notes |

| Finding | What became of it |
|---|---|
| `guards.md` line 3 said no guard is switched off while row 14 said the identity hook is not wired | Reworded in `cd73a4b16` |
| The plan said the identity hook and its tests are removed; both are still in the tree | The plan is amended on the issue: three other tests import helpers from its test file; removal is a criterion on POLY-320 |
| The scan leaves out tests and docs, which still name deleted skills | The criterion is amended in place to code that runs; shown to the Principal at the merge question |
| `drive` was not scanned | Scanned as `/drive`, with a plant |
| No plant covered the settings checks | `settings.json` is never planted in: two helpers are shown to bite on planted copies inside the test, with plants on the helpers |
| An inline comment in `retired-roles.txt` became a role name | The line is cut at `#`; a test and two plants |
| `check_feature_branch_invariant.py` was cited in the POLY-79 security read as a finish-time control; it is now gone for good | A question for the Principal at the merge; it had no caller since POLY-283 |
| Read 2: the kept-hooks check was a substring match | It needs a `python3` call of the script; a subtest and a plant |
| Read 2: the spawn test did not show `model: "fable"` | A second run on Fable, with a shutdown request, is in `spawn-test.md` |
| Read 3: the kept-hooks check does not tie a script to its event or matcher | Recorded, not fixed |
| Read 3: whether a reviewer still needs a shutdown request with team mode off | A criterion on POLY-320 |

Plants: 15 of 15 caught on `1e65b78a6ea0` (`plants.json`, `plants-output.txt`); `c4fef4a030cc` adds only the output file.

Not checked by the reviewer: any test run; the spawn runs beyond their record; that `c0f3fde10` is the Principal's own commit; the criteria left to the Principal.

No security reader: the risk script names gate and box only.

## Reviewed shas

- general: `c4fef4a030cc`
- blocking open: none
