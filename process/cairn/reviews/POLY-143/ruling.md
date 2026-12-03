---
kind: ruling
issue: POLY-143
author: architect
---

# POLY-143 ruling: CI and test-time follow-ups

Scope: `scope.md`. Measurements: `ci-closure.md` (devops), `timing-rank.md` (qa). Every figure below is from those two files, or is tagged `(unmeasured)`. An unmeasured figure is a target that the build measures and records in the PR. It does not gate the build.

Rule for every section: each rule names the test that proves it. That test must be **shown red on the fault** (the fault is planted in a scratch copy or a throwaway commit, the run goes red, the plant is reverted). The red run's command and its failing assertion go in the build-green record. A guard that has never been shown red does not count as a guard.

---

## 1. The pre-PR check

**What it is.** `infra/ci/pre-pr.mjs`, run as `pnpm pre-pr` (a root `package.json` script). It runs what CI's `lint` and `cairn` jobs run (the layer map is a `lint` step), on the committed `HEAD` in a clean checkout. It runs no containers, no browser and no database.

**Clean checkout.** `git worktree add --detach <os tmpdir>/polycarpic-pre-pr-<short sha> HEAD`, then `pnpm install --frozen-lockfile --prefer-offline` inside it (the pnpm store is shared, so this is fast). The checkout sits outside the repository, so vitest path filters in the main checkout never sweep it. It is removed on exit, whether the check passed or failed. Uncommitted changes are not checked, and the script says so in its first line when the tree is dirty. That is the point of the check: the layer-map failures on #175 and #176 were files that existed only in a working tree.

**Change keys.** `git diff --no-renames -z --name-only $(git merge-base origin/main HEAD) HEAD`, piped to `node infra/ci/changes.mjs` (the same classifier the `changes` job uses), gives the `needs.changes.outputs.*` values. The `cairn` job's own detector moves out of `ci.yml` into `infra/ci/cairn-changes.sh` (see D1). CI and the pre-PR check both call that script. The pre-PR check calls it with the anchor rule off: locally there is no "last green run", so the check never treats a push as ledger-only.

**Staying equal to `ci.yml`: the steps are derived, not listed.** The script parses `.github/workflows/ci.yml` with `yaml` (already a dev dependency), takes `jobs.lint.steps` and `jobs.cairn.steps` in order, and puts each step into exactly one of three classes:
- **run**: a `run:` step whose `if:` is true for the computed keys. It runs with the step's own `env:`, plus `CI=true` and `TURBO_SCM_BASE=<merge-base>`.
- **skip**: a step named in the script's `SKIP` table. Each entry is the exact step name plus a one-line reason (for example: Checkout, Set up Node/Python, Install pnpm, Locate/Cache pnpm store, Start clock, Record timing, Upload CI timing, Job report, Install the pinned Compose, The running Compose is the pinned one).
- **refuse**: anything else. That covers a `uses:` step that is not in `SKIP`, an `if:` the evaluator cannot read, or a `${{ }}` in `env:` that the script cannot resolve. A refusal exits 2 and names the step. A new CI step therefore either runs locally or makes the check fail loudly until someone classifies it. It never drops out silently.

The `if:` evaluator accepts only the grammar `ci.yml` uses today: `needs.changes.outputs.<key> == 'true'` and `steps.changes.outputs.run == '<v>'`, joined by `||`, plus `always()`. Anything else is refused.

**actionlint.** One pin file, `infra/ci/actionlint.json`, holds `{version, sha256: {linux_amd64, darwin_arm64}}`. The CI step and the pre-PR check both download from it and verify the sha. The pre-PR check replaces the CI step's `run:` body with its own download, keyed on the host platform. This is the one substitution, and it is named in `SKIP` with its reason. A missing or wrong sha fails the check; it does not skip it.

**Route count (D8).** The `!== 54` literal in `infra/ci/image.sh` goes. The expected count is computed at check time from the same source list the router serves (`AUTH_ROUTES`). Before this change, only the `image` job could catch a wrong count. Once the count is derived, the pin no longer exists.

**Cross-folder guard tests (D18).** The pre-PR check runs the full `run_tests.py` and the JS suite whenever `cairn-changes.sh` says `run=true`. CI does the same. Narrowing tests by touched path is not added to `run_tests.py`: the pre-PR check makes it unnecessary.

**Left to CI on purpose:** `guard` (gitleaks needs the PR range and its binary), `unit`, `db`, `e2e`, `image`, `provision`, `backup` and `deploy-real` (containers, browsers or a real host). The output ends by listing which of these CI will run for this diff, from the same keys.

**Time.** Two groups run at once, `lint` and `cairn`, each logging to a file in the temporary checkout that is printed when its group fails. Each step's seconds are printed. Budget: 6 min on the reference Mac when every key is on, 3 min typical `(unmeasured)`. The builder records three runs in the PR. The budget is not enforced by a test.

**Tests (tests/ci/pre-pr.test.ts), each shown red:**
- P1. With `--plan` and a set of keys, every `run:` step of `lint` and `cairn` is listed as run or skip. Red: delete a step's name from the derived list (a hard-coded list), or add a step to a fixture copy of ci.yml and see it missing.
- P2. A `SKIP` name that is not in ci.yml exits non-zero. Red: rename a step in the fixture.
- P3. A fixture step with `if: github.actor == 'x'` and an unknown `uses:` step are both refused, with exit 2. Red: make the evaluator default to false.
- P4. The checkout is clean: a fixture repository with an untracked file that a test imports fails under `pre-pr` and passes in the working tree. Red: run in place instead of in a worktree.
- P5. `infra/ci/actionlint.json`'s version equals the version the CI step uses, and the step reads the pin file. Red: change one of the two.
- P6 (D8). `image.sh` has no numeric literal compared with the route count. Red: put `54` back.

---

## 2. Sign-in waits and browser shards

**Waiting on seceng.** The test-only seam's form waits for `security-read.md` on the branch. Nothing below assumes what form it takes.

**What keeps the real limit, whatever the seam is.**
- `rate-limit.spec.ts` (the 429 spec and the expired-hold case it carries). Its leg already runs alone (`--project=rate-limit --no-deps`, its own runner, its own `serve.ts` server), so the seam is never on in that leg's server.
- Every `tests/db` limiter test. The seam exists only in the e2e server's start-up.
- Specs that stub a 429 by route (`second-step-held-page`, `setup-dialog-states`) do not touch the limiter and are unaffected.

**What the build must prove, whatever the form:**
- S1. The rate-limit leg's server runs at the production limit. The 429 spec still sees the sixth call refused, and it is shown red with the seam turned on in that leg.
- S2. The chromium legs record zero slot waits. `slot-waits.jsonl` is uploaded as part of each leg's artifact (today it is not uploaded) and a step fails the leg on any line in it. `slot()` reads its `max` from the same value the server uses, so the ledger and the server cannot disagree. Red: start a chromium leg without the seam.

**Shards.** Playwright splits by test count in file order, not by time: chromium-1 and chromium-2 each ran 129 tests and took 8.7 min and 2.9 min. The 12 tests that wait for a sign-in slot (666 s of chromium-1's 821 s) are the whole imbalance. Once those waits are gone, chromium-1 is about 155 s of test time `(unmeasured)`. So:
- **The two shards stay** if, after the seam lands, the dispatch run shows every leg's e2e step at 60% of the cap or less (360 s). Otherwise the matrix goes to `--shard=1/3..3/3`. The existing test already pins the `1..N of N` form, so adding a shard is a one-line matrix change.
- **The cap stays at 10 min.** `ci-e2e.test.ts` already pins it.
- If seceng's requirements cannot be met, there is no seam. The fallback is three shards. Each leg has its own server and so its own limiter bucket, which spreads the 12 waits across three buckets. The leg guard below then decides whether three is enough.

**The leg guard (an addition to the e2e job).** After the e2e step, a step runs `node infra/ci/leg-budget.mjs`, which reads `e2eLeg: {cap: 600, warn: 0.6, fail: 0.8}` from `infra/ci/budgets.json`. It fails the leg when the e2e step ran longer than 80% of the cap (480 s, which is two minutes under the cap). It warns above 60% (360 s). The step's start and end come from a clock line written immediately before and after the e2e command.

This guard is a **failing** budget. That is a deliberate exception to POLY-96's "a budget only warns" rule. The cap is a hard kill, and a leg within two minutes of it is one slow runner away from a timeout that prints nothing. The cost of failing is one shard added. The cost of a timeout is a re-run with no evidence of what went wrong.

**Tests, each shown red:**
- L1 (tests/ci/leg-budget.test.ts). 481 s exits 1, 479 s exits 0 with a warning, 359 s exits 0 silently. A missing clock line exits 1 (fail closed). Red: invert the comparison, or default a missing value to 0.
- L2 (tests/ci/ci-e2e.test.ts). Every leg runs the leg-budget step after the e2e step, with `if: success()` on the e2e step, and `budgets.json` has `fail` at 0.8 or below. Red: remove the step, or set `fail: 0.95`.

---

## 3. The deploy check's 600-second step

The ruling for this item waits for devops-143's reading of the cause of the 595 to 605 s "Real deploy" step. A fix is in scope only if it is cheap and sits outside the security-sensitive parts of the deploy path (scope.md). This section is filled in by an addendum once the finding is on the branch.

---

## 4. The database job

**4a. `gate-check.test.ts` (150 s, 293 tests, one clone each).** The gate prints one `FAIL` line per broken control and exits 1 on any `FAIL`. So plants that touch different objects can share a clone:
- Each `Plant` gains a `target` field (the object the plant alters). Plants are grouped into batches with no target in common. Each batch gets one clone, all its plants are applied, the gate runs once, and the test asserts **set equality** between the batch's `FAIL` lines and the expected lines. Extra lines fail the batch, and so do missing ones. A plant that breaks a second control therefore fails its batch and has to move to a batch of its own. The rule polices itself.
- Each plant **class** (object missing, RLS off, trigger dropped, trigger disabled, grant, definer, and so on) keeps one single-plant test on its own clone that asserts exit 1 and exactly that line. That proves the exit code per class, which a batch cannot.
- The two pass tests stay as they are.
- Rejected: applying plants inside a rolled-back transaction on one clone. `gate-check.sh` owns the psql call, so the plant would have to ride into the gate's session, which tests an invocation production never makes.
- Target: about −80 to −100 s of worker time, about −30 s of wall (qa estimate, `(unmeasured)`).

Proof, each shown red:
- G1. Delete one check from a scratch copy of `gate-check.sql`. The batch holding its plant fails and names the plant.
- G2. Replace one plant's SQL with `SELECT 1`. Set equality fails on the missing line.
- G3. A static assertion in the file: no two plants in a batch share a target. Red: give two plants the same target.

**4b. The 60 s hung-handler wait.** No test-only deadline. The `R4: the timers, driven (B16)` describe needs no database and no cluster state: it starts the product's `startWebServer` on port 0 with a fake handler. It moves out of `web-server-limits.test.ts`, which is in `SERIAL`, into a new `tests/db/web-server-timers.test.ts` in the parallel project. The new file is added to `DB_AREAS.ops.tests`. The real 10, 30 and 60 s timers and their bounds stay unchanged.

The 512-socket and RSS test stays in `SERIAL`, which is the reason that file is serial. Effect: about −60 s off the serial tail (timing-rank row 2: 67.7 s file, 60 s test), and 60 s more on one parallel worker `(unmeasured)`.

This removes the need for seceng to review a test-only deadline in this item.

Proof:
- T1. Set the hung-handler timer to 120 s in a scratch copy of `apps/web/src/ops/server.ts`. The moved test goes red.
- T2. The `db-areas` preflight goes red if the new file is missing from `DB_AREAS`, which it already does for any unmapped file.
- Run the moved file three times under the parallel project to show it is stable under contention. Record the three times.

**4c. Ports chosen by the OS, not from the pid (Q1, Q2).** Only two tests derive a port from the pid: `auth-service-main.test.ts:37` and `second-step-screens.test.ts:434`. The other `process.pid` uses are ids, not ports, and are out of scope. In order of preference:
1. Port `0`, reading the bound port back from the service's reported origin, if `startAuthService` already accepts 0 and reports the bound port.
2. Otherwise, `freePort` from `helpers/web-server.ts`, extended to probe the **address the service binds** (`0.0.0.0` for the auth service: the flake was `EADDRINUSE 0.0.0.0:42676`, and today's helper probes 127.0.0.1). The start is retried once on `EADDRINUSE`.

The product's port validation is not loosened to make option 1 possible.

Proof:
- R1. A static test in tests/ci (beside `db-harness.test.ts`) fails when any `tests/db` file uses `process.pid` in an expression assigned to a name matching `/port/i`. Red on today's two files.
- R2. The two tests keep every existing assertion, including R1.1's "one listener" check against the port actually bound.

---

## 5. The lighter gate

**Classifier.** `node infra/ci/changes.mjs --gate`, given the same NUL-separated diff (merge-base with `origin/main`), prints `gate=full` or `gate=light`. It is exported as `gateClass(paths)` beside `classify`. The result is **full** when any changed path:
- is a migration or its SQL (`packages/db/migrations/`, `packages/db/sql/`),
- is under `packages/auth/` (tests included),
- sets the `deploy` key,
- sets the `ci` key (`.github/workflows/`, `infra/ci/`, `tests/ci/`),
- or matches the `cairn` detector's own pattern (`scripts/cairn/`, `.claude/`, `process/WORKFLOW.md`, `process/TRACKER.md`, `.githooks/`). I read "workflow loops" as both the CI workflow and the process workflow.

Anything else is **light**. An empty diff exits 1, like the existing mode.

Classing an unknown path as light is safe here: a light loop still gets one full CI dispatch run. What it gives up is local container runs, not CI coverage.

**Tests (tests/ci/changes.test.ts), each shown red by deleting the matching rule:** one case per full trigger above; `apps/web/src/routes/x.svelte` and a `tests/db/*.test.ts` path are light; a mix of light and full is full; an empty diff exits 1.

**WORKFLOW text.** This lands in `process/WORKFLOW.md` → Implement, after "Tiered test gating":

> - **Pre-PR gate.** Before the PR, the lead runs `node infra/ci/changes.mjs --gate` on the branch diff (`git diff --no-renames -z --name-only $(git merge-base origin/main HEAD) HEAD`).
>   - `gate=light`: `pnpm pre-pr` green on the build-green sha, then one `gh workflow run ci.yml --ref <branch>` run green on the same sha, then the PR. No local container suites beyond the touched module's.
>   - `gate=full` (a migration, `packages/auth`, a deploy path, the CI workflow, or the process workflow): the full local gate as before, `pnpm pre-pr`, the dispatch run, then the PR.
>   - Either way, the PR's own run is the merge check, and a push after the PR opens follows the one-pusher rule.

---

## D1. The `cairn` job and a dispatch `base`

`infra/ci/cairn-changes.sh` (moved out of the inline `ci.yml` step, with the same logic) takes `EVENT_NAME`, `BASE` (the PR base, or the dispatch `base` input) and `ANCHOR=1|0`. A dispatch with an empty `base` gives `run=true`, as today. A dispatch with a 40-hex `base` diffs `base..HEAD` like a PR. A `base` that is not 40-hex exits 1.

Test (tests/ci/cairn-changes.test.ts, on a fixture repository): a dispatch with a `base` whose diff touches only `apps/` gives `run=false`, and one that touches `scripts/cairn/` gives `run=true`. Red on today's logic, which gives `run=true` for both. A further case: a malformed `base` exits 1.

## D2. The job clock starts first

In every job that sets `JOB_START`, the `Start clock` step is `steps[0]`, ahead of Checkout. Test: `ci-workflow.test.ts`'s existing assertion (which accepts `ss[0]` or `ss[1]`) is tightened to `steps[0]` for every such job. Red on today's ci.yml, where the clock is `steps[1]`.

---

## Open questions for the lead

1. Item 5: does "workflow loops" mean the process workflow too (`.claude/`, `scripts/cairn/`, WORKFLOW/TRACKER)? I made both full. Should `apps/auth/` count as full the way `packages/auth/` does (today it is full only through the `deploy` key, which leaves out its tests)?
2. Item 2: should the leg guard **fail** at 80% of the cap, departing from POLY-96's warn-only budgets? I rule yes. This needs the lead's acceptance.
3. Item 1: should the `guard` job's three node-only steps (pins, no experiments, bidi) also run in `pre-pr`? They take seconds. I left them out because they are outside the scope as written.
4. Item 1: does "Infra lint fixtures" need `docker compose` on the host? `(unmeasured)`. If it does, the local Compose version must equal the pin, or the check fails with that message.
5. Item 4b: moving the timers test makes seceng's review of a test-only deadline unnecessary for this item. Please confirm the requirements seceng is writing cover item 2 only.
6. `second-step-gates.test.ts` and `helpers/second-step.ts` derive ids from `pid % 90` and `pid % 97`, so two workers can collide. This is not a port, and I left it out of scope. Should it go to the deferred list?
