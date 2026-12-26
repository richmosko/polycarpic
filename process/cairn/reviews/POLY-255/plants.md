# POLY-255: planted faults

`PYTHONPATH=scripts/cairn/ci_hooks python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/POLY-255/plants.json`, on `b2a7f0078`, exit 0:

```
CAUGHT    a production cap raised past the budget
CAUGHT    a one-shot cap raised past the budget
CAUGHT    production shared_buffers left above a quarter of the cap
CAUGHT    the budget's spare set to nothing
CAUGHT    the policy pin left at the old cap
CAUGHT    staging shared_buffers left above a quarter of the cap
CAUGHT    a cap the budget cannot read counts as nothing
CAUGHT    a new service the budget's list does not name
8 of 8 caught
```

Survivors in earlier runs, and what each changed:
- "the policy pin left at the old cap" survived `test_deploy_guard.py` alone and the whole vitest infra suite: neither compares the shipped policy with the shipped compose files. The deploy tests as a set (`test_deploy_*.py`) catch it, and the row names them. Its pattern matches any failing deploy test, so it shows the set catches a stale pin, not which test does.
- "a service with no cap is skipped by the budget" survived: the explicit check was redundant, since a missing `mem_limit` already fails to parse and the service list test also sees it. The check was removed and the row now plants the parser's refusal.

The budget test was committed red first (`d4034522a`): 9,280 + 768 + 256 against 7,751.
