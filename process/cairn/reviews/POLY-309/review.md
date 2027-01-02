# POLY-309 review

Risk: `reviewed` (tests). One reviewer (Plan agent), one read. It ran no tests. No blocking finding.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `6baf8fa2d756..7a362afef4a1` | nothing blocking, 2 notes |

| Finding | What became of it |
|---|---|
| The `BEGIN; SET LOCAL ROLE r; ...; COMMIT;` form does not say that a failed statement leaves the shared session in an aborted transaction (25P02 on every later call until a ROLLBACK); the testing skill has the same gap | Left as it is: loud, not silent, and the criterion is the skill's form. A criterion on POLY-320 covers both texts |
| STATE's start date is 2027-01-02 while the commits are dated 2027-01-01 local | No change: ledger dates are UTC by rule |

Not checked by the reviewer: any test run; the 25P02 behaviour (read from the code, not run); callers outside `tests/db`.

## Reviewed shas

- general: `7a362afef4a1`
- blocking open: none
