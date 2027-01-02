# POLY-309 review

Risk: `reviewed` (tests). One reviewer (Plan agent), two reads. It ran no tests. No blocking finding in either.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `6baf8fa2d756..7a362afef4a1` | nothing blocking, 2 notes |
| 2 | `7a362afef4a1..3041760ad96d` | nothing blocking, no note |

Read 2 covers the closing commit and a merge of `main` at `5952874ee`, which brought in POLY-321's fixture change (reviewed on its own pull request at `1bed0afcdc91`, not reread here). The reviewer found the merge holds only main's blobs, no hand edit, and this branch's own files unchanged.

| Finding | What became of it |
|---|---|
| The `BEGIN; SET LOCAL ROLE r; ...; COMMIT;` form does not say that a failed statement leaves the shared session in an aborted transaction (25P02 on every later call until a ROLLBACK); the testing skill has the same gap | Left as it is: loud, not silent, and the criterion is the skill's form. A criterion on POLY-320 covers both texts |
| STATE's start date is 2027-01-02 while the commits are dated 2027-01-01 local | No change: ledger dates are UTC by rule |

Not checked by the reviewer: any test run; the 25P02 behaviour (read from the code, not run); callers outside `tests/db`.

## Reviewed shas

- general: `3041760ad96d`
- blocking open: none
