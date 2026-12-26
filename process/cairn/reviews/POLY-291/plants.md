# POLY-291: planted faults

`python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-291/plants.json`, on the tree of the commit before this file, exit 0:

```
CAUGHT    every reviewer on Fable, the reviewed class too
CAUGHT    start-feature: the other tiers lose their rule
CAUGHT    start-feature: the wrong agents
CAUGHT    WORKFLOW: Standard and Light on Fable too
CAUGHT    a risen loop keeps its Opus reviewer
CAUGHT    the override advice is dropped
CAUGHT    an agent file pinned to Fable, by its full id
7 of 7 caught
```

The first four are the faults the reviewer said the first tests would let through. The tests were committed red first (`ae2c99a2f`, two of three failing).
