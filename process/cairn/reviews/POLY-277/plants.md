# POLY-277, POLY-278: planted faults in the two scripts

`python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-277/plants.json`, run on `33544eeb4`, exit 0. Every row names the test that must fail (`must_match`), so a run that goes red for another reason is not a catch.

```
CAUGHT    risk: the infra rule dropped
CAUGHT    risk: the ledger rule dropped
CAUGHT    risk: the gate no longer guards itself
CAUGHT    risk: a folder joins the low list
CAUGHT    risk: package.json and Dockerfile names are not high
CAUGHT    risk: a path that cannot be trusted is not high
CAUGHT    risk: a path on no list is low
CAUGHT    risk: upper case slips past the rules
CAUGHT    risk: a bare folder name is not matched
CAUGHT    risk: a star rule matches one path only
CAUGHT    risk: a file rule matches by prefix
CAUGHT    risk: the answer is not the highest level
CAUGHT    risk: an unreadable change answers low
CAUGHT    risk: only the end state of the branch is read
CAUGHT    risk: tracked uncommitted edits are not read
CAUGHT    risk: untracked files are not read
CAUGHT    risk: git runs in the caller's folder
CAUGHT    risk: an uncommitted move is read as a rename
CAUGHT    risk: nothing read is low
CAUGHT    risk: the expected head is not compared
CAUGHT    risk: a short or empty expected head is accepted
CAUGHT    risk: GIT_DIR from the caller is obeyed
CAUGHT    plant: a passing test run counts as a catch
CAUGHT    plant: --must-match is ignored
CAUGHT    plant: how a catch is recognised need not be said
CAUGHT    plant: the file is not put back
CAUGHT    plant: a dirty file is planted anyway
CAUGHT    plant: an untracked file is planted
CAUGHT    plant: a symbolic link is followed
CAUGHT    plant: a file outside the repository is accepted
CAUGHT    plant: tests red before the plant still count
CAUGHT    plant: a plant found twice is applied
CAUGHT    plant: a plant that changes nothing runs
CAUGHT    plant: the planted file keeps the original's date
CAUGHT    plant: the restored file gets a new date
CAUGHT    plant: a hangup leaves the fault in place
CAUGHT    plant: a file that is not text ends in a traceback
CAUGHT    plant: every plant gets the same date
CAUGHT    risk: session instructions below the root are not high
CAUGHT    risk: page markup is low
CAUGHT    risk: the SECURITY doc is low
CAUGHT    risk: script under static is low
CAUGHT    risk: Dockerfile.web and .env files are not high
CAUGHT    risk: a test file under docs is low
CAUGHT    risk: the low list is matched in lower case
CAUGHT    plant: the test run has no time limit
CAUGHT    plant: a worker left behind outlives the timeout
CAUGHT    plant: a pattern that matches anything is accepted
48 of 48 caught
```

Survivors in earlier runs, and what each changed:
- "an unknown base is not checked": a second check covered the same case; the redundant line was removed from `risk.py`.
- "a rule dropped": the per-rule test read its rules from the script. The lists are now pinned whole in `tests/workflow/test_poly277_risk.py`, which sits under a high path.
- "a committed move is read as a rename": the end-state diff already reports the old name, so the flag on the log read was redundant and was removed.
- "the planted file keeps the original's date": the test did not put the plant in the same second as the original's bytecode. It now does.

The script that plants is also the script under test in the `plant:` rows. Those rows are run by the committed copy against its own planted text; the tests in `test_poly278_plant_fault.py` were also seen red with the script absent.
