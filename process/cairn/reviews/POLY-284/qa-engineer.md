<!-- The reader's table for this store, as written on 2026-12-31. What the lead placed, and what it left, is in review.md. -->
# POLY-284: qa-engineer memory store, sorted

Source: `.claude/agent-memory/qa-engineer/` (31 files besides MEMORY.md), read 2026-12-31 against the skills on `feature/poly-284-memory-into-skills` @ af26cfb67. Nothing was run. Skill line numbers are from that tree.

Counts: COVERED 18, PLACE 9, PLACE-UNRECORDED 3, ROSTER 1, STALE 0.

Abbreviations: T = `.claude/skills/testing/SKILL.md`, S = `testing/references/suites.md`, F = `testing/references/fixtures.md`, FE = `frontend/SKILL.md`, BE = `backend/SKILL.md`.

| file | type | answer | where or target | one-line lesson |
|---|---|---|---|---|
| ci-measurement-traps.md | feedback | PLACE | T Gotchas (2 lines) | Check the measured job ran before reading its times; prove a race with a slow child, not a sleep. Dropped, unrecorded: `gh run view --log` is empty while an attempt runs. |
| db-test-traps.md | feedback | COVERED | T:56 (cluster-wide reads), F:10 (TOTP once), T:30 (one guard per plant) | Parallel db files name no cluster-wide probe; capture a TOTP code once. Not covered and unrecorded: a vitest timeout cannot stop `spawnSync`. |
| feedback_absence-checks-need-plants.md | feedback | COVERED | T:47; also T:48 (guards-off fixture), T:33 (plant that did nothing), T:15 (whole pre-pr) | An absence check is green on an empty page and needs a plant. Roster part dropped (worktree memory path, seceng's agreement). |
| feedback_e2e-cross-worker-collisions.md | feedback | COVERED | F:15 and FE:36 (server-wide switch), T:57 (own user), T:59 (skipped on setup throw), T:61 (grep pins) | Server-wide state, aged sessions and per-user limits leak across the two workers. Not covered, unrecorded: close `browser.newContext` contexts in afterEach. |
| feedback_e2e-shared-fixtures-and-digit-names.md | feedback | COVERED | T:57, T:58, T:51, FE:25 (600 ms confirm guard) | A create control gets its own seeded entity; no seven digits; `exact: true`; DB_AREAS. Not covered, unrecorded: `dblclick()` passes the double-click test vacuously. |
| feedback_floors-from-run-json.md | feedback | COVERED | T:62 | Floors come from a JSON-reporter run. |
| feedback_never-pin-a-refused-state.md | feedback | COVERED | T:48 (refused state), T:50 (caller in both entities); BE:34 | Never build with guards off a state the route refuses. "Plant both bounds together" is in the drafted pair line below. |
| feedback_new-migration-runs-whole-db-battery.md | feedback | COVERED | T:52 | A new migration runs every `tests/db` file. |
| feedback_page-seat-plants.md | feedback | PLACE | T Planted faults | A case held by two guards is shown red with both removed. First note is covered at FE:24 (no clock in load data). guard-push note dropped as roster. |
| feedback_pinned-lists-and-ledger-reads.md | feedback | COVERED | T:61 (grep whole repo), T:75 (ledger-path test and the boundary test) | A changed list is pinned in tests of other languages. Roster part dropped (worktree memory path, the lead's ruling on values). |
| feedback_slot-grant-from-lead-only.md | feedback | ROSTER | n/a | The lead's "yours" and "clear" slot words. Its one technical note (a plant that changes nothing) is at T:33. |
| feedback_unit-sweep-excludes-infra.md | feedback | COVERED | T:60 | A unit sweep never names `tests/infra`. |
| fixtures-model-the-real-git-shape.md | feedback | PLACE | T Gotchas | A fixture for code that reads tracker state through git gives each loop its own branch and commit. The OR-arm half is at T:30. |
| hook-plants-need-consistent-fixtures.md | feedback | COVERED | T:46 and T:69 (fixture passes every other guard), T:33 (survivor is one of three things) | A survivor may mean an earlier guard, here git itself, stopped the case. The git-specific detail (copy the real admin folder, absolute `commondir`) is not in a skill and not in POLY-224's records. "Push the red sha before the builder" dropped as roster. |
| lint-rule-reds-poly188.md | feedback | COVERED | T:30 (each arm of a regex alone), T:69 (sibling check), work-issue:139 (pre-pr before review) | Plant every alternation branch of a lint regex alone. |
| mac-skips-linux-only-checks.md | feedback | PLACE | T Gotchas | Code that skips a check where `/proc` is absent is green on the Mac; name the CI job that proves it. |
| measure-bounds-with-logging-matchers.md | feedback | PLACE-UNRECORDED | T Gotchas (if wanted) | Read every timing bound's figure in one run by re-registering the matcher to log `got` and `bound`. The record states the method, no failure. |
| persona-and-staging-tests.md | feedback | PLACE | FE Browser tests and shots | Every window with a Save gets a browser test that presses it. Timing half is at T:63, weak plant at T:33. |
| plan-test-blind-spots.md | feedback | PLACE | T Gotchas | A plan test strips leading comments, fails closed, and counts bitmap index entries. CTE-scan and tie-order parts are not in a record. |
| plant-runner-and-hostile-text.md | feedback | PLACE | F Database tests | Journal text refuses bidi and control characters; hostile text is mixed-direction script with markup, planted at insert. The plant-runner half is superseded by `plant_fault.py` (T:21). |
| planted-fault-must-reach-the-guard.md | feedback | COVERED | T:14 and T:30 (plant each guard), T:33 (paired guards), FE:32 (plant reaches its assertion), T:52 (catalog pins) | Plant the guard's own fault; a green test may never reach the control. |
| project_db-run-and-bench-harness.md | project | COVERED | S:13 (one db file command) | How to run one db file. The POLY-166 bench lives only in gitignored `temp/poly-166-handoffs/` (one-off). The `__data.json` note is not in a skill and not in a record as a failure. |
| project_gate-traps-poly88.md | project | PLACE | F Browser tests | An e2e that expires a verification row runs in the `rate-limit` project. Minified-output absence check is T:47's rule. guard-push, container cleanup and "nothing more" dropped as roster. |
| provision-reds-need-a-control.md | feedback | COVERED | T:64, S:26, S:29 | A provision test carries a disarmed control. |
| python-plants-and-stale-bytecode.md | feedback | COVERED | T:65 | Python plants run with `-B`. |
| qa-loop-lessons.md | feedback | PLACE-UNRECORDED | T Gotchas (if wanted) | Three technical notes with no record: seat a founder in replica-mode entity plants; `--silent=false` for a timing line; over about 31 e2e reds the rest read "address outside 198.18.0.0/15". Grants, seceng's allowlist rulings and build-under-red are roster. The e2e command is at S:14. |
| refusal-fixture-passes-other-guards.md | feedback | COVERED | T:46 | A refusal fixture passes every other guard. Crossed seam names dropped as roster. |
| reproduce-ci-flakes-under-load.md | feedback | PLACE-UNRECORDED | T Gotchas (if wanted) | Reproduce a CI-only unit red in a Linux container held to 2 CPUs with busy loops, ten runs per arm. No record of the method. |
| scope-tests-need-wider-policy.md | feedback | COVERED | T:49; T:72 (static scan of every read), FE:18 (shell change runs the shell spec) | An entity-scope test needs a caller who sees more than the filter. |
| test-seams-and-ci-guards.md | feedback | PLACE | T Gotchas (1 line), FE Browser tests and shots (1 line) | An order test for every "A before B" rule; dialog behaviour is tested in Playwright. Covered: T:56, T:55. Unrecorded and dropped: apostrophe in a test title, backslashes in SQL template strings, `aclexplode`, the gitleaks pin. guard-push and seceng's confirmations are roster. |
| worktree-and-test-guards.md | feedback | COVERED | S:15 (the `-p <file>` form); enforced by `.claude/hooks/test_run_guard.py` | A whole `unittest discover` is refused; run one file. The skill gives the allowed command but not the words "discover is refused". Refused-command rule dropped as roster. |

## Drafted lines

### testing/SKILL.md, Planted faults

From `feedback_page-seat-plants.md` (also serves `feedback_never-pin-a-refused-state.md` and `hook-plants-need-consistent-fixtures.md`):

- When two guards hold one case, name both and also plant both removals together: the case must go red then. (POLY-226: the page seat cases stayed green with the shell's entity or row-level security removed alone, and went red with both.)

Record: `process/cairn/reviews/POLY-226/validation.md:35`, "guarded by a pair: the shell's entity and row-level security; either alone keeps them green".

### testing/SKILL.md, Gotchas

From `ci-measurement-traps.md`:

- Before reading a CI job's time, check the job ran in that run: a skipped job shows green. A dispatched run (`gh workflow run ci.yml --ref <branch>`) runs every job. (POLY-256: the pull request's first run skipped e2e and measured nothing.)

Record: `process/cairn/reviews/POLY-256/plants.md:28`, "The PR's first run (50527642873) skipped e2e: a ci.yml-only change set no `e2e` output."

- A suspected race is reproduced with a planted slow child on the slow side, run several times, before the fix. (POLY-256: a receiver test released a held port before a slow child had tried to bind; red twice in CI, reproduced 3 of 3.)

Record: `process/cairn/reviews/POLY-256/verdict-qa.md:18`, "It was red twice on 50533554311. Reproduced 3 of 3 on a planted slow child". The memory's "a 1 s sleep missed the window" is not in a record and is left out of the line.

From `fixtures-model-the-real-git-shape.md`:

- A fixture for code that reads tracker state through git has the real shape: each loop on its own `feature/<id>-*` branch with its own commit, a merged `origin/` ref never pruned, and `main` and `origin/main` at different commits. (POLY-265: the read took status from the lead's checkout, and a merged ref counted as live.)

Record: `process/cairn/reviews/POLY-265/arch-review.md:14`, "the open-loop set is read from the lead's checkout, where a second loop's issue is not open"; `:65`, "a merged branch that was never pruned still counts as live"; `:79`, "both fixtures point at the same seed commit". The record states the two faults and the fixture gap; that the first fixture passed on the fault is the memory's own statement.

From `mac-skips-linux-only-checks.md`:

- Code that skips a check where `/proc` or a cgroup is absent is green on this Mac without it. Name in the pull request the CI job or image test that proves the Linux path. (POLY-196: the parser's OOM-score check was skipped here and its unit tests passed without it.)

Record: `process/cairn/reviews/POLY-196/verdict-qa.md:35`, "A Mac has none, so the check is skipped there and the parser unit tests pass without it." The memory's "three tests red on the CI runner" is not in a record and is left out of the line.

From `plan-test-blind-spots.md`:

- A test that reads query plans strips leading SQL comments, fails on a statement it cannot class, and counts a Bitmap Index Scan's entries against the heap above it. (POLY-244: six reads that open with a comment were never planned, and a 44 s read counted as 2 rows a loop.)

Record: `process/cairn/reviews/POLY-244/parent-findings.md:5`, "Each of the six opens with a `-- POLY-238` comment, so it was \"other\""; `:22`, "A Bitmap Index Scan has none, so a BitmapAnd that matches every line". Not found in a record: the CTE-scan blind spot and the tie-order plant (searched POLY-244's issue and reviews for "CTE", "quadratic", "tie"; only a diagnostic JSON plan names a CTE Scan).

From `test-seams-and-ci-guards.md`:

- A rule of the form "A is checked before B" gets a test with A failing and B failing at once, for each bad state of A. (POLY-205: a mutant that asked for the step-up before the key survived; the order tests covered only an unset and a published key.)

Record: `process/cairn/reviews/POLY-205/mutation-check.md:11`, "SURVIVED, then killed: the existing order tests only covered an unset key and a published key".

### testing/references/fixtures.md, Database tests

From `plant-runner-and-hostile-text.md`:

- Journal text cannot hold bidi or control characters, in replica mode too, and journal rows take no UPDATE. Hostile text for a screen test is mixed-direction Hebrew and Arabic with markup, inserted as a 'manual' entry. (POLY-206: the check from migration 0039 refused the planned bidi fixture.)

Record: `process/cairn/reviews/POLY-206/qa-plants.md:46`, "The database refuses bidi controls … a CHECK that replica mode does not bypass". The record states the refusal and the fixture chosen; it does not say a first fixture failed, so the bracket's last clause may be cut to "(POLY-206)".

### testing/references/fixtures.md, Browser tests

From `project_gate-traps-poly88.md`:

- A test that lets a verification row expire lives in `rate-limit.spec.ts`, whose project runs after every other spec: BetterAuth deletes every expired row on any lookup. (POLY-88: another spec's request removed the expired hold and the test showed the wrong page.)

Record: `process/cairn/reviews/POLY-88/gate.md:33`, "another spec's request between the test's expiry and its click removes the hold". Checked: `apps/web/playwright.config.ts:18` still has the `rate-limit` project.

### frontend/SKILL.md, Browser tests and shots

From `persona-and-staging-tests.md`:

- Every window with a Save has a browser test that presses it, and a staging step is written against the built screen. (POLY-253: New connection sent no feed start, so every Save was refused; found by the Principal on staging.)

Record: `process/cairn/issues/POLY-253.md:18`, "The New connection window never got the date box and sends none"; `:16`, "From the Principal's walk on staging". That the older tests only pressed Skip is the memory's own statement.

From `test-seams-and-ci-guards.md`:

- Dialog behaviour is tested in Playwright with `page.route` mocks: the web unit harness renders through `svelte/server` only, where bits-ui `Dialog.Portal` renders nothing. (POLY-215, measured on OpeningDialog.)

Record: `process/cairn/reviews/POLY-215/test-seam.md:30`, "the bits-ui `Dialog.Portal` renders nothing there (measured on OpeningDialog)". This is a measured fact, not a failure: the record names no test that passed wrongly.

## PLACE-UNRECORDED: what was searched

- **measure-bounds-with-logging-matchers.md.** `process/cairn/reviews/POLY-187/row14-timing.md:3` records the method ("a wrapper that logged each `assertLess`/`assertGreater*` call"), with no failure behind it. Searched POLY-187's issue and reviews for "matcher", "expect.extend", "assertLess". Its side notes: the missing web build is at S:13; the others (a config importing `tests/db/vitest.config.ts` starts a container; a count-of-work threshold checked against the other pools) are in no record. Possible line: "To read the figure behind every timing bound, run once with a setup file that re-registers the matchers and logs `got` and `bound` (POLY-187, `row14-timing.md`)."
- **qa-loop-lessons.md.** Searched POLY-209's and POLY-262's issue and reviews for "replica", "founder", "23514", "silent", "198.18", "worker index", "address outside", and all of `process/cairn` and DECISIONS for "silent=false" and "outside 198.18". `seceng-209-read.md:50` says a planted Trust "has a founder seated as owner", with no failure. `--silent=false` appears only inside POLY-244's plant scripts.
- **reproduce-ci-flakes-under-load.md.** Searched POLY-221's issue and reviews for "cpus", "load", "busy", "per arm", "flak", "hypothesis", and all of `process/cairn` and DECISIONS for "--cpus", "busy loop", "under load", "CI-like load". POLY-221's records hold only the Linux container runs of the SC7 case (`plants.md:43`), not the load method or the 0/10 and 1/10 arms. Its mount advice also disagrees with the skill: the memory says Colima shares the home directory (mount from the worktree's `temp/`); S:26 and the later POLY-269 lesson say it shares only `/tmp/colima`. Check `colima ssh -- mount | grep virtiofs` before placing any line.

## Notes for the lead

- No file is STALE. Greps: `test_run_guard` (hook and three tests exist), `rate-limit` project (`apps/web/playwright.config.ts:18`), `tests/db/helpers/plan-scans.ts` and `page-plans.ts`, `tests/ci/gitleaks-pin.test.ts`, `apps/web/tests/e2e/client-address.ts` all exist.
- Residue that is in no skill and in no record, listed so it can be dropped on purpose: `spawnSync` ignores a vitest timeout (POLY-190); close `browser.newContext` contexts in afterEach (POLY-253); `dblclick()` passes a double-click test vacuously (POLY-192); `gh run view --log` is empty during a rerun (POLY-256); an apostrophe in a single-quoted test title is a parse error (POLY-205); SQL in a JS template string loses single backslashes, and a table owner passes `has_column_privilege` (POLY-215); `handle` never sees `/__data.json` (POLY-166); a changed `.gitleaksignore` moves the pin in `tests/ci/gitleaks-pin.test.ts` (POLY-205).
