# POLY-292: planted faults

`python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-292/plants.json`, on the tree of the commit before this file, exit 0: 26 of 26 caught. Each plant names the one test that must fail on it (`plants.json`).

The tests were committed red first at `edb522a71`: 22 of 24 failed with no script; the two that passed (an error outside a repository, a failing `gh`) pass for the wrong reason without a script and are held by plants since.
