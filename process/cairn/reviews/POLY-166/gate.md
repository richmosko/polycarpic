# POLY-166 — gate 3, build green (qa-engineer)

Tip 575e245a (code last changed at 5d66452e). One Mac, lid open, no other container, no sleep during any run below.

| Check | Result | Seconds |
|---|---|---|
| `tests/db`, whole folder | 119 files; 3297 passed, 1 skipped (`web-server-limits`, existing) | 453 |
| end to end, whole suite | 293 passed | 280 |
| unit tests (`turbo run test --force`) | 2139 passed, 19 of 19 tasks | |
| `tests/config` | 106 passed, 15 skipped | |
| hot path (ruling §6) | (a) 0.045×, (b) 1.22×, (c) 1.02×; limit 1.25× | |
| mutants | 30 planted, 30 killed (`red-run.md`) | |

`pnpm pre-pr` at 51b9b9af: every step ok but one, `lint: The running Compose is the pinned one` (this Mac has 5.8.1, the pin is
5.7.1; the branch does not touch it). It leaves the unit, image, db, e2e, provision, backup and deploy jobs to CI.

New db files: `per-entity-lock.test.ts` 53 tests, about 11 s inside the folder run; `locked-routes.test.ts` 7 tests, about 6 s alone
(serial: it takes port 3000). No same-day control run of `main` was made for the folder's total.

Open for the PR run: the time of the `ops` area, which Addendum 3 widened.

What the run found along the way, each fixed on the branch: older suites that built members with no MFA method (`red-run.md`,
as was / now); a 500 for a pending reset with no own Person (Addendum 4); the audit read at 2.07× (Addenda 5 and 6). (b) has little
room: one of its three rounds read 1.25.
