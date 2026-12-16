# POLY-215 qa verdict (qa-engineer)

**Validate: green on 86caa57f.** The tree at 83d488f4 equals 86caa57f except for planted-faults.md (the S12 plant 4c322ea2 and its revert e7ffdf1a sit between them).

## Evidence

| Axis | Result | Evidence |
|---|---|---|
| CI, every job | green | run [49679998281](https://github.com/richmosko/polycarpic/actions/runs/49679998281) on 86caa57f: cairn, guard, lint, unit, db ×3, e2e ×2 + rate-limit, backup ×4, image, provision, deploy-real, app |
| Security rows shown red on their fault | 23 local plants red, then restored; S12 red in CI | planted-faults.md; plant run [49682241547](https://github.com/richmosko/polycarpic/actions/runs/49682241547) on 4c322ea2 (6 reds: the 3 predicted, and 3 TRIGGER_COUNT detectors of the same fault) |
| Local db battery | 5106 of 5118 at 79cc6463 (12 reds: 9 old pins and the 4 Addendum 3 files); the 12 files then 217 of 217 at b1c74284 | verdict runs in this loop; CI db shards green on 86caa57f |
| Local e2e | whole suite 537 of 537 at bbcc5d81 + fixes; contra/chart/journal-entry 55 of 55 on 2d5857ed + mine | e2e changes after a first red: planted-faults.md § E2e cases |
| Criteria 1–5 | ticked, each with its proving test | POLY-215.md |

## Not covered

- Criterion 6 (balances and register under the parent) is deferred to POLY-206.
- The badge in Transactions' pickers (review line 2, Change category, Correct entry, Ungroup, Combine) is proved at the data level only: `postableAccounts` carries `contra` and `normalSide` (contra-routes). No e2e opens those pickers on a contra option.
- A closed picker's trigger shows no badge, by the designer's ruling (#je-contra-asset line 2, DESIGN 0.53.4). So F2 (the dialogs' `known` items without `contra`) has nothing to show, and its check is svelte-check on the required field.
- The S12 plant moved only the tag. The list's other half (the entry removed) is covered locally by drill-trigger-list and contra-catalog, not by a CI plant.
- S13 (0059's CHECK over existing rows on staging) is the lead's read before the merge. combine-migration and correct-import-migration show it on a populated test ledger.
- Seceng ruled the DR9 gap at record 59 bounded (no "contra ⇔ record ≥ 60" check).

## Suite time (CI job wall time, seconds; cap 900 s for each job)

There are no test timings on main at 9ba259bd: main's push builds skip the test jobs. Baselines are therefore the last green PR runs whose trees main merged: POLY-218's [49660847879](https://github.com/richmosko/polycarpic/actions/runs/49660847879) (e7077903) for db, e2e and unit, and POLY-227's [49625309291](https://github.com/richmosko/polycarpic/actions/runs/49625309291) (a8a44f36) for backup. These are different days and shared runners, and there was no same-day control.

| Job | Baseline | 86caa57f | Change |
|---|---|---|---|
| db (1/2/3) | 275 / 398 / 273 = 946 | 290 / 420 / 312 = 1022 | +76 (+8%); largest shard 420, 47% of cap |
| e2e chromium (1/2) | 318 / 352 = 670 | 315 / 425 = 740 | +70 (+10%); largest shard 425, 47% of cap |
| e2e rate-limit | 148 | 124 | −24 |
| unit | 84 | 109 | +25 |
| backup (1/2/3/4) | 388 / 405 / 437 / 369 = 1599 | 353 / 401 / 333 / 377 = 1464 | −135 (noise; one drill case added) |

No job is within 20% of its cap (720 s).
