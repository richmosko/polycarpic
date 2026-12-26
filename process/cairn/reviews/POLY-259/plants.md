# POLY-259: planted faults

`python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-259/plants.json`, on the tree of the commit that carries this file, exit 0:

```
CAUGHT    a template with no treatment offers only what its accounts carry
CAUGHT    a treatment in use is not offered
CAUGHT    the template's treatments are not offered, only those in use
CAUGHT    every treatment returned, as before
CAUGHT    the type's template is not followed
CAUGHT    the named template is ignored
CAUGHT    the function runs as its caller
CAUGHT    EXECUTE is given to a second role
CAUGHT    nothing found answers NULL
CAUGHT    a user's own type is followed to a template
10 of 10 caught
```

The first four rows change the page read in `packages/ledger/src/chart.ts`; the other six change migration 0068, and each run migrates a fresh database with the fault in it.

Survivors, and what each changed:

- "The base template's treatments left out" (first design): every entity carries the base rows' treatments on its own accounts, so the in-use clause already offers them. The base clause was removed and the row with it.
- "EXECUTE is left with PUBLIC" (removing the migration's REVOKE): `packages/db/sql/roles.sql` already withholds EXECUTE from PUBLIC on every function `poly_journal` creates, so the fault changes nothing. The REVOKE stays, as in every other migration; the row became "EXECUTE is given to a second role".
- "The template's treatments are not offered, only those in use" was named by the reviewer as a likely survivor: a fresh chart carries every treatment of its template, so the in-use clause gave the same list. A test now removes the one account carrying a treatment and expects it still offered; the fault is caught.

The tests were committed red first: `b84e07e04` (the lists, six of seven fail on main's code) and the function's tests, red with the function missing (`42883`), before migration 0068. The function's first shape (one argument, a member check, a standing read of `entity` for `poly_journal`) was dropped before it was committed: `poly_journal` holds no standing read of `entity`, and the two-argument shape needs none.

The three POLY-263 page-test rows are in `process/cairn/reviews/POLY-263/`.
