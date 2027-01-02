# POLY-317 review

Risk: `high` (box). One reviewer (Plan agent, Fable), three reads. It ran no tests and planted nothing. No blocking finding in any read.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `d3d317c26998..31235101e473` | nothing blocking, 3 notes |
| 2 | `31235101e473..1491e983a81d` | nothing blocking, 2 notes |
| 3 | `1491e983a81d..01cc34b77e44` | nothing blocking, no note |

| Finding | What became of it |
|---|---|
| The guard's folder came from `TESTS_DIR`: from a linked worktree it watches the worktree's folder while a stray receiver writes the main checkout's | `helpers.real_metrics_dir()`; the four sibling files and the helper's fallback are a criterion on POLY-320 |
| The guard is weaker than "byte for byte", and where no receiver runs only the pid file trips it | A direct test reads the test receiver's own pid file and sessions folder; criterion 2 amended in place to name the guard's tolerances |
| No planted fault was run | The real fault writes live state and is not planted; the red commit shows the guard tripping; one safe plant is caught by the direct test |
| Read 2: the direct test waited on a file written before the port is bound, and read the pid file written after it | It waits until the pid file holds the receiver's pid; an absent file reads as empty |
| Read 2: the criterion was reworded by the author mid-review | It lists everything the guard tolerates; shown to the Principal at the merge question |

Plants: 1 of 1 caught on `68cb7efc281d` (`plants.json`, `plants-output.txt`); `01cc34b77e44` adds only the output file.

Not checked by the reviewer: any test run; the plant run.

No security reader: the risk script names box only.

## Reviewed shas

- general: `01cc34b77e44`
- blocking open: none
