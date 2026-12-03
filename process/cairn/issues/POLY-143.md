---
id: POLY-143
title: CI and test-time follow-ups
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: [ci, tooling]
priority: null
pr: null
created: 2026-11-12
updated: 2026-12-03
---

An umbrella for small CI and test-time items found in the POLY-141 and POLY-87 loops. None blocks a feature; each is taken when the `db` job's same-day median on `main` nears its 100 s warning budget, or when a loop is already in the files concerned. The timing rule these serve: a loop's cost is the branch's battery-step median minus `main`'s at the merge base, same session, at least three runs each (POLY-87 ruling, "Timing guard").

## Acceptance criteria

- [ ] The sign-up test seeds run through the `sql.ts` worker, not one `docker exec psql` per statement, with one owner and entity shared per describe block; `tests/db/auth-signup-invite.test.ts` loses about 3 s of CI file time and no condition (qa-87's analysis, 26.0 s on run 43342512609). — deferred to POLY-184
- [x] The `ci:db` timing record reads the job's wall time; today its clock starts after checkout and reads about 9 s short. — tests/ci/ci-workflow.test.ts: `POLY-143 D2: in every job that sets JOB_START the `Start clock` step is steps[0], ahead of Checkout`
- [x] A `workflow_dispatch` run with a `base` input runs the cairn filter, so a timing or area run does not pay the full cairn suite (about 110 s) each time. — tests/ci/cairn-changes.test.ts: `a dispatch with a base whose diff touches only apps/ gives run=false`, `a dispatch passes its base input to the script`
- [ ] If the `db` job's same-day median on `main` passes 100 s: the serial group runs beside the parallel one on a second Postgres cluster (POLY-141 ruling, criterion-1 tuning), with `ops-hardening`'s timing test re-measured under contention. — deferred to POLY-184
- [ ] The host-psql fallback in `tests/db/helpers/pg.ts` either checks for psql >= 16 or is removed: the POLY-147 helpers use `\bind`, CI runs psql inside the Postgres image (17.x), and a developer's host psql can be older (14 on the Principal's machine). — deferred to POLY-184
- [ ] `tests/infra/image` is explained on macOS: on 2026-11-15 two local runs on the POLY-148 branch (which changes nothing those tests read) failed different tests each time (a 10 s hook timeout in `postgres.test.ts` and a 5 s timeout in `caddy.test.ts`; then three permission and `archive_command` assertions in `postgres.test.ts`). No control was run on `main`, and CI skipped the `image` job for that PR. Either the suite is made reliable locally or the difference from Linux is written down. — deferred to POLY-184
- [x] **A lighter gate for loops that change only the web UI** (Principal, 2026-12-02, from POLY-181). The local gate runs CI's exact commands and so repeats the PR's CI run. For a loop with no migration, no `packages/auth` change and no infra or workflow change, WORKFLOW names a lighter gate: the affected test files locally, then one `workflow_dispatch` CI run on the branch before the PR, in place of the full local run. The full local gate stays for loops that add a migration or touch deploy code. Before it becomes the rule: measure what a dispatch run costs in GitHub minutes, and state how a loop is classified so the choice is not a judgment made mid-loop. Numbers from POLY-181 (commit times): design 13 min, build about 35 min elapsed, the local gate over 20 min, CI on a feature PR about 13 min (last three feature PRs). — tests/ci/changes.test.ts: `changes.mjs --gate: the lighter-gate classifier` (one case per full trigger, light paths, empty diff exits 1); tests/workflow/test_poly143_gate_class_text.py: WORKFLOW names the gate and says the class never decides the security review; measured dispatch cost: run 47196043311 (399dcb42) 70 runner-minutes, run 47193564807 about 56 (per-job seconds from `gh run view --json jobs`, each rounded up to a whole minute, summed); the repository is public, so Actions minutes are not billed
- [ ] **Two runners can use the browser suite at once on one machine**, or WORKFLOW gives the slot to one named runner per stage. On POLY-181 qa and frontend queued for the single slot three times and twice sat idle waiting on each other (fixed subnets, one container suite at a time). — deferred to POLY-184
- [x] **The first browser shard has room again.** On PR #187 (POLY-181, run on 2bc231dc) the `chromium-1` e2e step took 512 s against its 600 s cap; the whole job took 563 s, against 460 to 491 s on four runs the day before (POLY-134, POLY-177). `chromium-2` took 237 s. Rebalance the split (a third chromium shard, or shard by measured time) so no leg is within two minutes of the cap, and have `tests/ci` fail a leg that passes a stated share of it. — tests/ci/leg-budget.test.ts (`481 s fails the leg`, `the shipped budgets.json holds e2eLeg {cap 600, warn 0.6, fail 0.8}`) and tests/ci/ci-e2e.test.ts (`the step after the e2e step runs infra/ci/leg-budget.mjs`); measured: CI run 47193564807, chromium-1 261 s of 600 s

## Comments

### @team-lead — 2026-11-12

From the POLY-142 loop (`process/cairn/reviews/POLY-142/build-gate-qa.md` @ 1e8868c; architect verdict @ b168176): `tests/db/operator-invite.test.ts` runs 12.4 s as a file against the ruling's 7 s estimate, and the db battery median moved +7 s locally (57 s against 50 s on main, n = 3). The architect's suggestion: one cloned database and one fewer child process. Candidate for this umbrella.

### @team-lead — 2026-11-15

Follow-up from POLY-147 (merged via PR #127) added to the list above; source: `process/cairn/reviews/POLY-147/` (ruling, security-review, verdict) and devops-147's findings.

### @team-lead — 2026-11-15

Follow-ups from POLY-148 (merged via PR #129) added above; source: `process/cairn/reviews/POLY-148/spike.md` (§1, §2, §6 and seceng's reading in §7).

### @team-lead — 2026-11-16

From the POLY-89 loop (merged 2026-11-17, PR #131). (1) `ops-status` (30 tests) and `ops-hardening` (3) fail on a fresh checkout with `Failed to load tsconfig '$app/tsconfig': Tsconfig not found` (apps/web/src/ops/status.ts): `.svelte-kit/tsconfig.json` comes from `svelte-kit sync`, which a fresh worktree lacks. Run the sync before `tests/db`. (2) POLY-89 added about 17 s (32%) to the db suite: 70 s against 53 s on main, same day, two runs each, for 147 more tests in 4 files. Two of those files run serial because they share the poly_auth fixture role.

### @team-lead — 2026-11-18

From POLY-152 and PR #134:
- **N5 (second sighting):** `svelte-kit sync` has to run before `tests/db` in a fresh worktree.
- **Re-check by 2026-12-17:** the dependency audit ignores GHSA-fc5q-39xc-vjpf (`picomatch`, no patched release; `process/DECISIONS.md` 2026-11-17). `tests/ci/audit-exemption.test.ts` fails after that date. On or before it: check for a fixed release, then remove the `auditConfig.ignoreGhsas` entry in `pnpm-workspace.yaml` or move the date with a note here.
- seceng's note on PR #134: the pin checks that the audit step and the guard step carry the same condition; narrowing both together would pass it.

### @team-lead — 2026-11-18

**Test Postgres containers leak (Principal asked for a long-term fix, 2026-11-18).** On 2026-11-18 the dev machine had 24 `poly83-qa-*` containers running, 13 of them between 30 hours and 5 days old (removed by hand, with `poly147-bench`); 11 more were left by one loop's runs within 25 minutes.

Diagnosis, from reading the code (not yet reproduced):
- `tests/db/helpers/pg.ts:42-53` starts `docker run -d --rm --name poly83-qa-<random>` and returns a `stop()`. The container is removed only if that `stop()` runs.
- Callers: `tests/db/global-setup.ts:15`, `tests/db/bench/global-setup.ts:8`, `apps/web/tests/e2e/serve.ts:24`. Nothing stops the container when the process is killed (a tool timeout, a cancelled run, a teammate shutdown, Playwright killing `serve.ts`), and `serve.ts` can throw between `startServer()` and its first `stop()` (it did this loop: the seed check at line 51 throws with the container already up).
- The name is random and the container carries no label, so nothing can tell a live run's container from an orphan, and nothing reaps.

Criteria for the fix (one change in `tests/db/helpers/pg.ts` plus its callers; qa-engineer owns the harness):
- [ ] Every harness container carries labels: a fixed marker, the owner's pid and start time, and the checkout path. — deferred to POLY-184
- [ ] `startServer()` first removes labelled containers whose owner pid is no longer alive on this host; a test starts an orphan (owner pid dead) and shows the next start removes it, and shows a container with a live owner is left alone. — deferred to POLY-184
- [ ] The container ends on its own when its owner dies, even on SIGKILL: either a hard lifetime (for example 2 hours) or a lifeline the container watches. A test kills the owner with SIGKILL and shows the container gone within the stated time. — deferred to POLY-184
- [ ] `stop()` is registered for exit, SIGINT and SIGTERM as soon as the container starts, and `serve.ts` cannot throw past it; a test makes the seed check throw and shows no container left. — deferred to POLY-184
- [ ] `poly147-bench` and any other fixed-name container get the same treatment. — deferred to POLY-184
- [ ] A one-line `pnpm` script removes every labelled orphan; the team-lead runs it at loop close. — deferred to POLY-184
- [ ] CI is unaffected (`POLY_TEST_PG_URL` path starts no container). — deferred to POLY-184

### @team-lead — 2026-11-19

From the POLY-149 loop (`process/cairn/reviews/POLY-149/gate.md`, verdict N3). Four additions:
- **The db suite is 28% slower.** 76 s on `main` (902 tests) to 97 s (1,059 tests) locally, one control and one branch run at low load; CI's `db` job went from 2 min 22 s to 3 min 12 s. `tests/db/second-step-lock.test.ts` is the largest addition (eight nine-lock sequences of real sign-ins on two paths). Look for a cheaper way to reach a lock in a test.
- **Parallel suites overload the machine.** With three teammates running db suites at once the load average reached 32 to 63; runs took 1,048 s and hit 60 s timeouts, test Postgres failed to become ready, and containers vanished mid-run. All passed on a quiet machine. A gate must be measured alone; consider a lock or queue so only one db suite runs at a time.
- **The e2e server leaks its container every run.** `apps/web/tests/e2e/serve.ts` left one `poly83-qa-*` container after each of three gate runs (the leak already described above).
- **Typecheck in a local gate is mostly cache.** 18 of 19 packages came from the turbo cache; say so in gate.md or force a clean run.

### @team-lead — 2026-11-20

From POLY-150 (merged 2026-11-20, PR #141). First to fix: CI's `unit` job went from 1 min 46 s to about 5 min 24 s.

1. **Sign-in limiter waits.** The e2e suite waits about nine times for the 5-per-minute sign-in limit: 2.3 to 2.7 min locally, 4.3 min on the runner (80 tests). It grows with every sign-in test.
2. **Leaked containers.** The e2e server leaves one `poly83-qa-*` container per run; six were left by one teammate in one sitting.
3. **"Too many clients".** `tests/db/helpers/sql`'s `must` keeps one open client per database, so a file that clones per plant hits the limit. `gate-check.test.ts` moved to the psql helper; others may hit it.
4. **Failure output is wiped.** A failed e2e run's output in Playwright's `test-results/` is overwritten by the next run. Keep failures somewhere that is not overwritten. Kit's passkey re-check test failed once on 2026-11-20 and its cause is unproven for this reason.
5. **Dev tools on `latest`.** The root `package.json` asks for `latest`, so an install in a feature branch moves them unasked (this loop: eslint 10.15.0, turbo 2.11.13, vitest 5.1.1, minimatch 11.0.9; CI ran vitest 5.1.1 while the local gate ran 5.1.0). Pin them exactly.
6. **Hand-pinned route count.** `infra/ci/image.sh` pins the auth route count (49 to 52 this loop) and only CI runs it. Derive it, or pin it in `tests/ci` beside route-policy-shape so the local gate catches it.
7. **Seam test cold import.** `apps/auth/src/seam.test.ts` timed out at 5 s on the runner; it now imports once in `beforeAll`. Watch it.
8. **gitleaks.** `tests/db/second-step-screens.test.ts:306` writes a literal dummy auth secret that the `generic-api-key` rule flags; one fingerprint is in `.gitleaksignore` (seceng build-review §7, SECURITY C-82). Replace the literal with a generated value. Run gitleaks in the local gate or pre-push so a finding shows before the PR opens, and have the CI step print the rule, file and line with the value redacted.
9. **Push guard.** `cairn guard-push` checks the sub-issue's paths, not the parent's, so a file added to the parent alone is refused. A teammate ran the guard and the push in one step and the push went out past the refusal. Make the push depend on the guard's exit code.

### @team-lead — 2026-11-21

From the POLY-138 loop (2026-11-21): `tests/db/auth-routing-pool.test.ts` "a timer scheduled inside withSession that calls connect() after commit rejects" failed once on CI (run 44925366365, promise resolved where a rejection was expected) and passed on the re-run of the same commit and on every run since. Timing-dependent; find the race or widen the test's wait.
From POLY-137: the db suite is about 30 s slower (148 s against 138, 116 and 114 s on a same-day control, which carried 33 fast environmental failures); accepted by the architect at 0.14 s per added test. The 33 `ops-status` and `ops-hardening` failures on a tree without `svelte-kit sync` are worth a clearer error.

### @team-lead — 2026-11-28

From POLY-88 (verdict `process/cairn/reviews/POLY-88/verdict.md` @ 770cda5f). Three test-infrastructure items. (1) BetterAuth deletes every expired verification row on any lookup, so an e2e test that expires a row is order-dependent; any new expiry spec runs in the serial project, or the sweep is stubbed in e2e (qa's gate @ 5ffb505f, cause measured). (2) Each Playwright run leaves one Postgres test container behind (`poly83-qa-*`); the lead removed thirteen by name during this loop. (3) The db battery grew by 45 s (278 s to 323 s, +121 tests, one run each); about 25 s is the provider-deadline tests waiting out real 10 s deadlines, which a fake clock would remove.

### @team-lead — 2026-11-28

From POLY-88's finish gate (2026-11-28): `run_tests.py --gate finish` failed three times in a row on tests/test_otel_receiver_watchdog_attribution.py (ForeignSessionFilterTests: test_no_session_id_attribute_at_all_is_kept_unconditionally and test_own_session_with_a_direct_transcript_is_kept, each "0 != 1 ... got []"), with six teammate sessions and nine worktrees live. The same file passes alone (18 OK) and the whole suite passes with `--serial --gate finish` (2017 OK, 3 skipped); the branch changed nothing under scripts/cairn. The two tests depend on something the parallel run or the live sessions disturb.

### @team-lead — 2026-11-29

From POLY-168's CI (run 46304634033, db job): `tests/db/auth-service-main.test.ts` failed once with `listen EADDRINUSE 0.0.0.0:42368`. Its port is 41000 plus a pid-derived offset, inside Linux's ephemeral range (32768–60999), so a live socket can hold it on CI; macOS starts its range at 49152, so it cannot reproduce locally. `second-step-screens` uses an overlapping range. Fix: an OS-assigned port (freePort) in both files. Also from POLY-168: deploy-real's B4 helper started a second createAuth process inside the 192m auth container; it now hashes directly.

### @team-lead — 2026-11-29

From POLY-170: every local web e2e run leaves one `poly83-qa-*` Postgres container running after it ends (seven removed by name by the lead in one session; cause not measured, gate.md). Fix the harness teardown. Also from the same loop: `cairn`'s test_run_guard refuses CI's own `unittest discover` commands for tests/infra/ops locally, so a gate can only cite CI's provision job for those suites; decide whether the gate owner should have a tier that allows them.

### @team-lead — 2026-11-30

Scheduled by the Principal on 2026-11-30: this umbrella runs as its own loop straight after POLY-M1 closes, ahead of POLY-M2's feature work. The Principal's question that prompted it: "do we just have too many tests in CI? has anyone looked if tests are redundant or could be consolidated? This will quickly become prohibitive as we add many more features". Nobody has audited for redundancy. Scope for that loop, in order of likely payoff: (1) rank per-file timings from the records already kept; (2) remove the sign-in rate-limit waits from the browser suite (seceng rules the test-only mechanism; it must be impossible to enable in production); (3) a redundancy audit by qa and seceng: map each test to the condition it proves, and where a condition is proven at several levels keep the cheapest test that fails on the fault; (4) tiering: per pull request only what the change can affect, everything on main and nightly; (5) close the recurring faults for good.
From POLY-169 (2026-11-30), measured: CI's browser step ran 115 tests in 6.0 min and timed out at 8 min with 151; the limit is now 10 min, the most `tests/ci` allows (devops-169 @ bc8263bc; the step now prints each test and its time). The db battery went 1713 to 1899 tests over POLY-171 and POLY-169. Three items already on this list cost a CI run or a clean-up each on 2026-11-30: the hand-pinned auth route count in `infra/ci/image.sh` (53 to 54), a cold-import timeout (`packages/auth/src/hash-limit.test.ts`, 535 ms first case), and the e2e container leak (Playwright SIGKILLs `serve.ts`; a throw while seeding skips `stop()`; both fixed by qa-169 in POLY-169, the labelled-reaper criteria above still open). Risk until this loop runs: POLY-129, POLY-133 and POLY-134 add browser tests and may reach the 10-minute cap; raising it needs a ruling.

### @team-lead — 2026-11-30

Measured in POLY-169 (qa-169's verdict, `process/cairn/reviews/POLY-169/verdict.md`): in one 152-test browser run the two workers waited 722 s between them for the sign-in service's real five-a-minute limit (`.auth/slot-waits.jsonl`; 455 s of it on `/sign-in/email`); this is the likely driver of the browser suite's growth (not isolated). Same day, same Mac: db 335 s for 1742 tests on main against 332 s for 1900 on the branch (no measurable change); browser 5.6 min for 115 tests against 8.3 min for 157. CI's Web e2e step: 6.0 min before, 8.3 min at 152 to 155 tests, limit 10 min.

### @team-lead — 2026-11-30

Second sighting of the port flake, on POLY-169's PR (run 46400863838, db job, first attempt; green on a rerun of the job): `tests/db/auth-service-main.test.ts`, "the database lost under the auth service (POLY-160 R5)", `listen EADDRINUSE 0.0.0.0:41620`. The fix is on POLY-155 (comment of 2026-11-25): take a free port from the OS, or retry on EADDRINUSE; check the worker and web outage tests for the same scheme. It was to be the first commit of the next loop touching `tests/db`; three loops touched it and none did. First item of this loop.

### @team-lead — 2026-11-30

Second occurrence in two PRs: `tests/db/auth-service-main.test.ts` failed PR #173's db job with `listen EADDRINUSE 0.0.0.0:41368` (run 46461247455; PR #172 hit the same on port 41620). Passed on a rerun of the same commit both times. The test picks a port that something else in the parallel battery can hold; fix it in this loop (bind port 0 and read the assigned port).

### @team-lead — 2026-11-30

From POLY-91: two db tests rebuild the migration journal by cutting a fixed migration number (K5 in `auth-second-step.test.ts`, I3 in `enter-session-slide.test.ts`); each breaks whenever a migration is added and needed a one-line edit. Make the cut relative to the migration under test. Also: backend and qa both skipped db files they judged out of reach by object names, and CI caught I3; any new migration reaches every journal fixture, so a migration loop runs the whole db battery before the PR.

### @team-lead — 2026-11-30

From POLY-129 (backend-129, 2026-12-01; read from the code, not yet shown by a run): `scripts/cairn/check_dist_freshness.py` compares directory trees, so a generated pair whose output is a single file always reads fresh. POLY-129 works around it by writing `apps/web/openapi/openapi.json` into its own directory. Fix here: handle a file output (about five lines plus a test).

### @team-lead — 2026-11-30

From POLY-129's security review (`process/cairn/reviews/POLY-129/security-review.md` @ 7e587dd9), three tidy-ups: (1) remove the `cross-spawn` override in `pnpm-workspace.yaml` at the next eslint bump, once eslint's own range resolves to 7.1 or later (seceng X4). (2) `apps/web/src/hooks.server.ts`: the `__data.json` branches never match, because SvelteKit strips the suffix first; they fail safe; replace with `event.isDataRequest`. (3) `GET /api/v1/entities/{id}/members` reads every member of all the caller's entities and filters in JS; a cost only, not an exposure; narrow the read when it matters.

### @team-lead — 2026-11-30

From POLY-129's architecture review (2026-12-01): `tests/db/vitest.config.ts` sets `oxc: { tsconfig: false }` for every tests/db file behind an `as never` cast, so a vitest upgrade that renames the key drops it without a type error. Pin it with a test or a typed option.

### @team-lead — 2026-12-01

Third occurrence of the port flake: PR #175's first run, db job, tests/db/auth-service-main.test.ts, listen EADDRINUSE 0.0.0.0:42508 (2026-12-01); green on the next run. Also from POLY-129: add tests/layers in a clean checkout (no apps/web/.svelte-kit, no apps/web/node_modules/$app) to the pre-PR checks; CI caught two layers failures local runs missed.

### @team-lead — 2026-12-01

From POLY-174 (PR #176, 2026-12-01), test and CI follow-ups to fold in here. (1) The single container slot was coordinated by message and cost about a dozen round-trips and two overlapping runs: give the db and e2e runners one lock file they check, so "one container suite at a time" needs no messages. (2) `src/ops/zone.test.ts` timed out at 5.7 s against 5 s under load 62 during qa's gate (24/24 alone; CI passed it). (3) Every migration with a back-fill or a new CHECK on an existing table gets a test over rows that already exist; POLY-174 found the gap only at the lead's look at staging and added `tests/db/migration-0031.test.ts`. A CI check that fails when a migration contains UPDATE or ADD CONSTRAINT and no `migration-<n>.test.ts` names it would keep the rule. (4) Two `postgres.test` secret-file permission cases cannot pass on Docker for Mac and two Python suites are refused by the run guard locally: say so where a local gate lists its checks. (5) Loop caps: POLY-174 made 117 commits, 69 of them tracker commits from the lead's re-closes after each ruling revision; `cairn close` on a plan sub-issue could batch re-closes, or the cap could count code commits only.

### @team-lead — 2026-12-01

From POLY-133 (PR #178, 2026-12-01). (1) The web e2e suite now runs as its own `e2e` job in three legs (two Chromium shards, rate-limit alone). On the PR run 46774037774 the longest leg's job took 459 s; its step measured 433 s on run 46770738848, 167 s inside the 600 s cap, with the heavy specs in shard 1 and `entities.spec.ts` kept whole. The legs are uneven (433 s and 172 s); a rebalance was not measured. Take it when that step nears 480 s. (2) Billed minutes rose by an estimated 2–4 per run (devops, unmeasured against billing). (3) The loop's commit count was 68 against the cap of 15, 42 of them tracker commits; same cause as POLY-174. (4) `actionlint` is not installed locally, so a workflow edit's first lint is CI's; it cost two dispatch runs here.

### @team-lead — 2026-12-01

From POLY-134 (PR #180, 2026-12-02; verdict.md F3, F4). (1) The bidi guard (`infra/ci/check-bidi.mjs`) reads a UTF-16 text file as UTF-8, so control characters in it are missed; decode on a UTF-16 byte-order mark. Whether the build reads such a file is unmeasured. (2) The mail's link-shaped-name filter keeps a dotted quad written in full-width digits (U+FF10–U+FF19); whether any mail client links it is unmeasured. (3) INFRA's version was not moved when the guard's lines were added (1.3.54 before and after).

### @team-lead — 2026-12-01

From POLY-177 (PR #182, 2026-12-02). (1) `tests/db/auth-service-main.test.ts` › "the database lost under the auth service (POLY-160 R5) › a request that needs the database fails with a logged auth.request_failed, then works again" failed once in CI (run 46802904931, branch tip af201a58) and passed on the next two runs and in qa's local battery; nothing in that loop touched it and main's history was not checked. Treat a second failure as a flake to fix. (2) In that loop every builder pushed before qa's tests existed, so each red was shown against the parent sha; the architect's verdict reads three reds as "the code did not exist yet". (3) Three teammates' file writes turned typed escapes into literal bidirectional characters in one day (a migration, a verdict, an earlier CI script); the guard caught each.

### @team-lead — 2026-12-02

From POLY-79 (Principal, 2026-12-02: deferred here). `cairn close` under-counts cost. Measured cause: the telemetry receiver files each flush under one issue, read from the main checkout's branch at flush time (`scripts/cairn/otel_receiver.py`, `_current_branch` and `resolve_issue`: "one resolution per flush"). So a parallel loop's tokens, spent in worktrees on another branch, are filed under the main checkout's issue. Roles are recorded plain in `token-usage.jsonl`; a suffixed teammate name is not the cause. Not explained: POLY-137 has no ux-designer rows at all; find that cause before building. Fix to rule on: attribute each row by its own session's worktree branch. Until then, treat recorded actuals as a floor.

### @team-lead — 2026-12-03

Feature started. Branch: `feature/poly-143-ci-test-time-follow-ups`.

### @team-lead — 2026-12-03

Scope decided by the Principal (2026-12-03): test time first, five items, recorded in `process/cairn/reviews/POLY-143/scope.md` with the two inventories (about 54 distinct items), the time-to-closure measurement and the timing rank. Sub-issues POLY-143a to POLY-143e filed; the estimate is $133 across them. Everything else on this umbrella is deferred to later loops. The POLY-79 notes are placed at `reviews/POLY-143/notes-from-poly-79.md`.
