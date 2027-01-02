# POLY-302 review

Risk: `high` (box). One reviewer (Plan agent, Fable), three reads. It ran no tests and planted nothing. No blocking finding in any read.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `c86592339ea7..9f4265e8b272` | nothing blocking, 3 notes |
| 2 | `9f4265e8b272..8196ced988c8` | nothing blocking, 1 note |
| 3 | `8196ced988c8..739792388581` | nothing blocking, no note |

| Finding | What became of it |
|---|---|
| The second plant matched on the test's name, which a passing run can print | It matches the count assertion's message |
| The deleted comment held PT-105's ruling ("grace stays 1.0"), which this change reverses | The comment at the line names the reversal and why; shown to the Principal at the merge question |
| Two comments said two tests use the constant | Three |
| Read 2: the comment said one second "lost that race in CI", which the record does not show | "can lose that race there" |

Plants: 2 of 2 caught on `36f25c2d870b` (`plants.json`, `plants-output.txt`); since then the test file differs in one comment line and `otel_receiver.py` not at all.

Not checked by the reviewer: any test or plant run. Not shown: which test went red in CI run 52261578500. The "still running" status check has no plant of its own.

No security reader: the risk script names box only.

## Reviewed shas

- general: `739792388581`
- blocking open: none
