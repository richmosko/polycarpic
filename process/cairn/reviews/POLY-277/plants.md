# POLY-277, POLY-278: planted faults in the two scripts

`python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-277/plants.json`, on the commit that pins the rule list:

```
CAUGHT    risk: the infra rule dropped
CAUGHT    risk: the ledger rule dropped
CAUGHT    risk: the gate no longer guards itself
CAUGHT    risk: package.json is low
CAUGHT    risk: a path that climbs out is low
CAUGHT    risk: git unreadable answers low
CAUGHT    risk: only the end state of the branch is read
CAUGHT    risk: uncommitted and untracked files are not read
CAUGHT    plant: a passing test run counts as a catch
CAUGHT    risk: a rule dropped (renovate.json)
CAUGHT    risk: a file rule matches by prefix
CAUGHT    plant: --must-match is ignored
CAUGHT    plant: the file is not put back
CAUGHT    plant: a dirty file is planted anyway
CAUGHT    plant: tests red before the plant still count
CAUGHT    plant: a plant found twice is applied
CAUGHT    plant: a file outside the repository is accepted
17 of 17 caught
```

Two earlier runs each had one survivor, and each changed something:
- "an unknown base is not checked": a second check covered the same case, so the redundant line was removed from `risk.py`.
- "a rule dropped": the per-rule test read its rules from the script, so a dropped rule dropped its test too. The whole rule list is now pinned in `tests/workflow/test_poly277_risk.py`, and that file is itself a high-risk path.

The script that plants is also the script under test in seven rows. Those rows are run by the committed copy against its own planted text; the thirteen tests in `test_poly278_plant_fault.py` were also seen red with the script absent.
