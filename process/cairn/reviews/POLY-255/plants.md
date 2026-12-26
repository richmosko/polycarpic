# POLY-255: planted faults

`python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-255/plants.json`, on the commit that cuts the caps:

```
CAUGHT    a production cap raised past the budget
CAUGHT    a staging cap raised past the budget
CAUGHT    production shared_buffers left above a quarter of the cap
CAUGHT    the budget's spare set to nothing
CAUGHT    the policy pin left at the old cap
```

The last row first SURVIVED against `test_deploy_guard.py` alone and against the whole vitest infra suite: neither compares the shipped policy with the shipped compose files. The deploy tests as a set (`test_deploy_*.py`, run with `PYTHONPATH=scripts/cairn/ci_hooks`) catch it, and the row now names them. That run was made with `--no-baseline`; the same tests were green on the unplanted commit in the full ops run (820 tests).

The budget test itself was committed red first (`d4034522a`): 9,280 + 768 + 256 against 7,751.
