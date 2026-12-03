---
kind: red-run
issue: POLY-143
author: qa-engineer
---

# POLY-143 red run (qa-143)

Each block: command, files, result on the parent sha, and the reason each test is red. A test red because its script does not exist is red for the right reason (the builder's file is the thing under test); behaviour cases go green only when the contract in each file's header is implemented.

## Gate 1: item 4a prototype (Pr1 to Pr3), run 2026-12-03, no commit (prototype deleted)

Command: `pnpm exec vitest run -c tests/db/vitest.config.ts tests/db/zz-proto-gate.test.ts --project db-parallel` (one container, Docker, this Mac). Result: 1 passed, 7.75 s. Plants: trigger drop, trigger disable, table grant, column grant, EXECUTE to PUBLIC, SECURITY INVOKER, `pg_proc` body edit, RLS off, unsent mail row, the 402-day row rewritten without its own BEGIN/COMMIT, plus a syntax-error plant and a plant after it.
- Pr1: the FAIL lines of all 10 plants are byte-identical between the transactional batch and today's per-clone path.
- Pr2: after the batch the gate on the shared clone prints `gate: pass` (exit 0); the tail run after the last rollback also prints `gate: pass`.
- Pr3: the syntax-error plant has no `applied:N` line and no FAIL line; the plant after it applies and matches.
- Cost measured: batch 12 plants in 200 ms (17 ms each). Per-clone path: clone 105 to 132 ms, plant 66 to 79 ms, gate 93 to 125 ms (about 300 ms a plant), so about 284 plants take 5 s as a batch against about 85 s of the 150 s file time. The 150 s total is under 3-worker contention.

## Gate 2: tests/ci, parent sha fd439baa plus this commit's test files

Command: `pnpm exec vitest run -c tests/ci/vitest.config.ts tests/ci/pre-pr.test.ts tests/ci/changes.test.ts tests/ci/cairn-changes.test.ts tests/ci/leg-budget.test.ts tests/ci/ci-e2e.test.ts tests/ci/ci-workflow.test.ts`
Result: Test Files 6 failed, Tests 52 failed | 174 passed (226). The 174 are the pre-existing tests and the controls; no container, browser or server started.

| ruling id | file | red tests | why red |
|---|---|---|---|
| P1 to P3, P4, P5, P6 | tests/ci/pre-pr.test.ts | 13 of 14 | `infra/ci/pre-pr.mjs does not exist` (10); `infra/ci/actionlint.json` missing (1); `image.sh` still compares `AUTH_ROUTES` length with a literal (1); the P4 control (the step passes in the working tree) is the one that passes |
| item 5 (`--gate`) | tests/ci/changes.test.ts | 17 new | `--gate` is not a mode today: the CLI prints key lines, so `gate=` is null (15 full cases, the light and mixed cases) and the two empty-input cases |
| D1 | tests/ci/cairn-changes.test.ts | 9 of 9 | `infra/ci/cairn-changes.sh does not exist` (7); ci.yml still holds the inline `PATTERN=` (1) and no `inputs.base` in the step env (1) |
| L1 | tests/ci/leg-budget.test.ts | 8 of 8 | `infra/ci/leg-budget.mjs does not exist` (7); `budgets.json` has no `e2eLeg` (1) |
| L2 | tests/ci/ci-e2e.test.ts | 3 new | the e2e step writes no E2E_STEP_START/END; the step after it is job-report, not leg-budget; budgets.json has no `e2eLeg.cap` |
| D2 | tests/ci/ci-workflow.test.ts | 2 | `lint`'s steps[0] is Checkout, not Start clock (the new test and the tightened old assertion) |

Not red-checked here: the behavioural cases that need the builder's script (each shows red now only through "does not exist"). The builder's build-green run shows them green; the mutation each title names (`[red if: ...]`) is the plant to show red afterwards.
