# POLY-259 and POLY-263: planted faults

`python3 -I .claude/skills/testing/scripts/plant_fault.py --timeout 900 --plants process/cairn/reviews/POLY-259/plants.json`, on `15d2fd5d0`, exit 0:

```
CAUGHT    a template with no treatment rows offers only what its accounts carry
CAUGHT    a treatment in use is not offered
CAUGHT    the type's template is not followed
CAUGHT    every treatment returned, as before
CAUGHT    quick category: choosing the current category opens the confirm
CAUGHT    journal row: only the cells are tinted
CAUGHT    picker: the text runs under the search icon
7 of 7 caught
```

The three page-test rows rebuild the web app with the fault in it before the test runs.

A survivor in the first run, and what it changed: "the base template's treatments left out" survived, because every entity carries the base rows' treatments on its own accounts and the in-use clause already offers them. The base clause was removed and the row with it.

The tests were committed red first: `b84e07e04` (six of seven fail on main's code) and `909c8d2b5` (four of four fail).
