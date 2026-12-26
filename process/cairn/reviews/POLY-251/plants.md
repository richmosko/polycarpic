# POLY-251: planted faults

`python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-251/plants.json`, on the tree of the commit before this file, exit 0:

```
CAUGHT    the string path has no hidden-command check
CAUGHT    the object path keeps the first-word check
CAUGHT    comments are not read before the first word
CAUGHT    a nested block comment ends at its first close
CAUGHT    a line comment is not read
CAUGHT    only the first statement is read
CAUGHT    after a statement, only a bare `;` is looked behind
CAUGHT    SET and PREPARE are not named for a later statement
CAUGHT    savepoint commands are let through after a statement
CAUGHT    the check refuses every text with a comment
CAUGHT    the session form is dropped from the grammar
CAUGHT    a line comment ended by a carriage return is not looked behind
CAUGHT    a later-statement word is refused with no `;` in the text
13 of 13 caught
```

The first runs on the real database (`tests/db/auth-routing-pool.test.ts`); the rest on the pure unit file. The last three are the faults the reviewer said the first tests would let through.

The tests were committed red first at `17c08b8d3`: 45 of 61 unit tests and 5 of 5 database tests failed on main's code. On the database, a commented COMMIT reached Postgres as a real COMMIT.
