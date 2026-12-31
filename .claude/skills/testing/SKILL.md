---
name: testing
description: Use when writing or changing tests, at the red step of an issue, when a suite fails, or when a test must be shown to fail on a planted fault. Holds the test-first loop for one session, which suite runs for which paths, the standing fixtures, and the planted-fault script.
---

# testing

One session writes the tests and the code. Nobody else checks that a test can fail, so the session proves it with a script.

## The loop

1. **Red.** Write the tests from the acceptance criteria before the code. Run only the touched area (see `references/suites.md`). Commit the red tests alone, with the failing count in the message.
2. **Green.** Write the code until the touched area passes. Run the area, not the world: CI is the gate for everything else.
3. **Prove the tests.** For every guard, refusal or security rule the change adds or moves, plant its fault and show a named test fails. See below. On a low-risk change with no guard in it, skip this step and say so in the PR.
4. **Before the PR:** `pnpm pre-pr` on the committed head. It covers the lint, cairn and guard jobs.

A test changed to make it pass is a finding, not a fix: say in the PR why the old expectation was wrong.

## Planted faults

`scripts/plant_fault.py` plants one fault by exact text replacement, runs the tests you name, restores the file, and prints `CAUGHT` or `SURVIVED`. Run it, do not read it.

```
python3 -I .claude/skills/testing/scripts/plant_fault.py --file <path> --find '<guard text>' --replace '<fault>' --must-match '<the failing test or message>' -- <test command>
python3 -I .claude/skills/testing/scripts/plant_fault.py --plants process/cairn/reviews/<ID>/plants.json
```

- Exit 0 means every fault was caught. Exit 1 means one survived: the tests are not done. Exit 2 means nothing was proven (the plant did not apply, or the tests were red before it).
- Write the plants as a JSON list in `process/cairn/reviews/<ID>/plants.json` and commit it: it is the evidence, and anyone can rerun it. Paste the script's output into the PR.
- One guard per plant. Plant each branch of an OR and each arm of a regex alone.
- `--must-match` is required: give the guard's own failure, a test name or an assertion message. A run that goes red in setup, on an import error or on a flaky test has not seen the fault. `--any-failure` takes its place only where the output cannot tell failures apart, and the row's name says why.
- `--no-baseline` is for a control only: a row that is expected red before the plant. It is never used to get past red tests.
- A survivor is one of three things: the plant did nothing, a second guard covers the same case (name both), or the test is missing. Find out which before writing anything down.
- When one failure can come from several calls, fail each call alone (POLY-269: a test failed every git call at once and two faults survived).

## Which suite

Read `references/suites.md` for the command per path and for what cannot run on this Mac. Read `references/fixtures.md` before writing a database or browser test.

## Gotchas

- A server can answer a request before it has handled it. A test that changes state right after the answer races the handler: wait for the effect (the row on disk), then change state.
- Read the line that says OK or FAILED, never only the count line. A test file was committed red after only its count line was read.
- A docstring on a Python workflow test takes the place of the test's name on the result line of `-v` output, so a plant whose `must_match` names the test reads as a survivor. Use a comment.
- A refusal test asserts the error code and the message, and has a passing case beside it. "It fails" also passes on a broken guard.
- A refusal fixture must pass every other guard, or removing its own guard changes nothing.
- A check that something is absent is green on an empty page. It needs a planted fault.
- Never build, with guards off, a state the product refuses. It proves nothing about the product.
- An entity-scope test needs a caller who can see more than the filter allows; otherwise row-level security hides a dropped filter.
- A cross-entity test needs a caller who is a member of both entities, and one who is a member of only the other. A foreign key can hide the leak.
- A new `tests/db` file needs an entry in `DB_AREAS` (`infra/ci/changes.mjs`) and in `tests/ci/db-areas.test.ts`, or CI never selects it.
- A new migration: run every `tests/db` file once before the pull request (`pnpm exec vitest run -c tests/db/vitest.config.ts --exclude '.claude/**'`). Catalog pins and journal fixtures go red far from the change. A new function is pinned by name in several files: grep `tests/db` for the last function added and update each list. CI catches a miss, at the cost of a run. (enforced: `db_gate.py`, POLY-292)
- On this Mac, run that full `tests/db` pass a few files at a time (the same command with file paths): every file in one run fills the container disk, and the reds it then prints are "No space left on device", not the change. The CI `db` shards are the whole-suite check. (POLY-305)
- `must` from `tests/db/helpers/sql.ts` keeps one session per database for the whole file, so a bare `SET ROLE` reaches every later statement. The call returns the last statement's rows, so a read is the last statement of its call and the role ends in a `finally`: `try { must('SET ROLE r; SELECT …', db) } finally { must('RESET ROLE', db) }` (`search-rls.test.ts`). Writes whose rows are not read may use `BEGIN; SET LOCAL ROLE r; …; COMMIT;` in one call. `must` from `helpers/pg.ts` starts a fresh psql per call. (POLY-305)
- A new trigger or table moves the typed counts in `tests/db/pgtap/04_tenancy.sql`, `02_rls_catalog.sql` and `drill-trigger-list.test.ts`.
- Parallel database files must not name `pg_stat_activity`, `pg_locks` or `pg_terminate_backend`. Put such probes in a helper.
- A browser test that creates data gets its own seeded entity and user. Shared ones collide across the two workers.
- In browser tests, names hold no run of seven digits, and `getByText` takes `exact: true`.
- A vitest suite reads "skipped" when its setup throws. Count skips per file.
- A unit sweep never names `tests/infra` or `tests/db`: they start containers.
- When a constant or list changes, grep the whole repository. Several lists are pinned in tests elsewhere.
- Take a test-count floor from a JSON-reporter run. `vitest list` undercounts `each`.
- Timing bounds: small data and a tenfold margin. Shared runners have run eight times slower.
- A plant in a `tests/infra/provision` file cannot be shown red by a plain run: put a control in the file that disarms the guard and expects the attack to succeed.
- Python: the plant script writes no bytecode. If you plant by hand, run with `-B` and clear `__pycache__`.
- Check that every `find` in a plants file occurs once before the run; one bad row ends the whole run with exit 2.
- In a plants file, `test` is a list (`["sh", "-c", "<command> 2>&1"]`), never a string. A string ends the run with exit 2 and proves nothing. (POLY-290)
- A plant in `packages/` or `apps/web/src` that a database route test must see needs the web build in its test command: the route calls the built bundle. (POLY-290)
- A guard whose test also trips a neighbouring guard is not isolated: the neighbour's refusal stands in for it. Give the fixture a case that passes every other guard. (POLY-296)
- `must_match` names the failing assertion (its label or its values), not the test's title: a title matches any failure in that test, setup included. (POLY-290)
- Edit a value in a formatted JSON file in place. Loading and dumping it rewrites every line.
- A read added to a page function (`PAGE_READS` in `tests/layers/poly-238-page-filter.test.ts`) must filter every table it names by the page's entity, joins and subqueries included (SECURITY C-97). Run that file after any change to a listed function.
- A change that refuses or rewrites a text: grep every test for texts of that shape (`grep -rn '; *COMMIT' tests`) and run each file found, not only the changed module's own tests. (POLY-251: one database test in another file sent such a text and went red in CI.) (enforced for database tests only: `db_gate.py`, POLY-292)
- When a fix replaces a check with another, rerun the old check's plants against the new one before pushing: the replacement can refuse less. (POLY-315: a pinned list of known lines replaced a read pattern, and `cat /tmp/*.log`, refused before, passed.)
- A new `tests/workflow` test that names a ledger path (STATE, DECISIONS, a tracker folder) beside `REPO_ROOT` is flagged by `test_cairn_test_boundary.py`: run that file with the new one. Drop the name if the test does not open the file; a pass-through entry needs a true reason. (enforced: that test, in `pnpm pre-pr`)
- A migration test that expects a raised message matches a value the message carries, never the bare text: `migrate` prints the failed statement too, RAISE literal and placeholder included, so the bare text matches with the guard removed. (POLY-313: a plant that removed a precheck survived.)
