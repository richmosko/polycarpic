# POLY-282 review

Risk script: `high` (gate: two skill files and a workflow test). One reviewer, three reads.

## Findings

| Read | Finding | What became of it |
|---|---|---|
| 1, `5801800b3` | BLOCKING: criterion 2 ticked with no recorded real use of the backend and frontend skills | Backend's use is on record (POLY-300, start comment). Frontend's is not: the criterion is unticked and deferred to POLY-316, which carries a criterion for it. `892a69516` |
| 1 | NOTE: no test names `e2e_run.sh` | Test added in `test_poly307_verify_skill.py`; two plants. `892a69516` |
| 1 | NOTE: a new line in `captures.md` cited no issue | POLY-301 cited. `892a69516` |
| 1 | NOTE: "enforced" overstated what the merge gate checks | Narrowed to the merge question and lines outside the block. `892a69516` |
| 1, 2, 3 | NOTE: "Tall pages" in `captures.md` still says it was not run | Left as it is: it says so, and it sits in a reference file |
| 2, `892a69516` | NOTE: the deferral had no comment | Comment added on POLY-282. `8424ed021` |
| 2 | NOTE: the executable-bit assertion had no plant | Assertion dropped; the skill runs both scripts through `sh` and `python3`. `8424ed021` |
| 2, 3 | NOTE: POLY-299's last box is ticked, and its record shows the load but not whether the skill helped | Left ticked with that said in its proof line; shown to the Principal at the merge question |

## Plants

Run on `8424ed021`: `python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-282/plants.json`

```
CAUGHT    verify: the browser run is no longer a command in the skill
CAUGHT    verify: the staging read is no longer a command in the skill
2 of 2 caught
```

## Not checked

The reviewer ran nothing and did not read the session logs behind the statement that no issue loaded the frontend skill.

## Reviewed shas

- general: `8424ed021`
- blocking open: none
