---
id: POLY-187
title: CI and test follow-ups 3
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [packages/**, apps/**, tests/**, scripts/**, infra/**, .github/workflows/**, layers.json, eslint.config.js, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, .dockerignore, Dockerfile, docs/INFRA/**, process/WORKFLOW.md, process/cairn/reviews/POLY-187/**, process/cairn/issues/**]
labels: [ci, tooling]
priority: P3
pr: null
created: 2026-12-03
updated: 2026-12-20
---

Items moved out of POLY-184 when its scope was set (Principal, 2026-12-03): the local test harness, and the items left open. None blocks a feature. Evidence: `process/cairn/reviews/POLY-143/inventory-qa.md` and `inventory-devops.md`.

## Local test harness

- [ ] The sign-up test seeds run through the `sql.ts` worker with one owner and entity per describe block (`tests/db/auth-signup-invite.test.ts`).
- [ ] The host-psql fallback in `tests/db/helpers/pg.ts` checks for psql >= 16 or is removed.
- [ ] `tests/infra/image` is explained on macOS (two local runs failed different tests each time, 2026-11-15).
- [ ] Two runners can use the browser suite at once on one machine, or WORKFLOW gives the slot to one named runner per stage.
- [ ] Harness containers: labels (marker, owner pid and start time, checkout path); `startServer()` removes labelled orphans; the container ends when its owner dies; `stop()` registered for exit, SIGINT and SIGTERM; `poly147-bench` and other fixed-name containers likewise; a one-line `pnpm` script removes labelled orphans; CI unaffected.

## Left open

- [ ] If the `db` job's same-day median on `main` passes its budget: the serial group runs beside the parallel one on a second Postgres cluster (POLY-141 ruling).
- [ ] `infra/ci/*` ships in the runtime image although the app runs none of it (Dockerfile copies the build stage's whole `/app`; `.dockerignore` does not drop `infra/`). seceng: P3, least privilege, not a hole.
- [ ] The Compose pin (`infra/deploy/compose-version` 5.7.1) against Docker Desktop's 5.8.1 on the Principal's Mac: `pnpm pre-pr`'s Compose step fails locally. Moving the pin touches the checksums, the staging box, test fixtures and INFRA; 5.8.x is unmeasured against the policy lint.
- [ ] Every other OPEN row of the two POLY-143 inventories (container-suite lock, redundancy audit, cost attribution and loop caps).

## Found in POLY-184 (seceng's notes, both fail safe)

- [ ] F11: every worktree on one machine builds the same local image tag `polycarpic:ci`, so another worktree's build between pre-pr's build and its check would be the image checked. pre-pr checks the image id its own build step produced.
- [ ] F14: pre-pr's match for the `tests/layers` covering step compares the whole `run:` body, and the real `ci.yml` step has two lines, so layers readers are always named not run even when lint runs them. Match one line, and give the test fixture the real step body (`tests/ci/pre-pr-readers-lint-covered.test.ts`).

## Found in POLY-229 and POLY-230 (2026-12-15)

- [ ] The `lint` job's cap is 10 minutes and it takes 7 m 51 s on a normal run; run 49509723556 was cancelled at the cap on a slow runner (every step about 30% slower). Give it headroom of at least 50%, or split it.
- [ ] The retry of the provision test's `docker build` on ETIMEDOUT (`tests/infra/provision/box.ts`) has no test that makes the first build time out.
- [ ] Timing tests on shared runners: the self-stop margin test went red 4 times in 9 `cairn` runs on the POLY-230 branch (elapsed 1.37 to 2.64 s in CI against 0.15 s on the dev machine, each on a slow suite run of 214 to 241 s). A same-day control of the `cairn` job on `main`'s code before POLY-230 (run 49600683986, re-run) passed 5 of 5 with slower suites (371 to 503 s), so the reds came with the branch: its cold lookups run eight git processes at a time, the one suspect left after the warm-up thread and the new test file were ruled out, and not measured. POLY-230 widened the test's window from 2 s to 10 s, which gives margin without removing that cause. Measure the margin figure in CI with the lookup pool at 2, 4 and 8 workers and keep the smallest that holds the cold-flush time. Sweep `scripts/cairn/tests/` and `tests/` for other elapsed-time assertions with less than 10x over the measured figure, and widen them or replace them with a count of work.
- [ ] The self-stop test writes its `SELF_STOP_MARGIN` figure to the CI job summary, which `gh` cannot read. Put it where a script can collect it (the timing artifact), or drop the line.
- [ ] `/finish-feature`'s metrics sync runs only when `process/cairn/metrics` is a worktree; on the Mac Mini it is a plain ignored folder, so CI timings are ingested into a file no branch carries. Mount the worktree (`ensure_metrics_worktree.py`) or say in the skill what to do when it is absent.

## Comments

### @team-lead — 2026-12-04

Two intermittent failures seen during the POLY-107 loop, neither in code that loop touched:
- e2e `providers.spec.ts:209` (the reset page on a common password: the alert did not appear within 5 s) failed once in run 47287876601; it passed in runs 47281956510 and 47306724790 on the same branch.
- `tests/ci/pre-pr-gitleaks.test.ts` "the pin with a leading v, and the bare pin" failed once locally while a container suite was running on the same Mac; it passed alone (16 of 16) and in the next whole run (1317 passed).

### @team-lead — 2026-12-06

Three follow-ups found during POLY-64, none caused by it. (1) `tests/infra/backup/uploader.test.ts:42` ("R4 the run…") races with real WAL archiving: the stack's Postgres runs the production config (`archive_mode` on, `archive_timeout` 300) and `archive-wal.sh` writes into the same `wal` spool the test plants into, so a real segment archived between `clearSpool()` and `runUploader()` adds a `verified` line (seen once: PR #199 run 47643179676, an extra `…00000001000000000000000A.age`). Fix the harness so the planted set is isolated from live archiving; qa's diagnosis was `temp/2026-12-06-qa-uploader-diagnosis.md` in its worktree. (2) `tests/ci/pre-pr-gitleaks.test.ts` "the pin with a leading v" runs 4.7 to 5.4 s against a 5 s limit in a whole `tests/ci` run on the Principal's Mac (2.7 s alone); it passes in CI. (3) seceng, POLY-64 build review (`security-review.md`, C-33): `errOf` in `packages/config/src/log.ts` reads an error's own `code` and `name` outside any try, so an Error whose getter throws makes the logger throw.

### @team-lead — 2026-12-06

Correction to the comment above: item (1), the uploader WAL race, was fixed inside POLY-64 after it failed two PR runs in a row (not rare: both about 7.5 minutes into the job). `tests/infra/backup/uploader.test.ts` now runs with the stack's Postgres paused, per seceng's ruling in `process/cairn/reviews/POLY-64/security-review.md` @ b39f6b11 (A1 to A4). Items (2) and (3) remain open here.

### @team-lead — 2026-12-06

From POLY-191's validate (qa, 2026-12-07): (1) apps/web/src/routes/error-page.test.ts did not start once: ENOTEMPTY renaming node_modules/.vite/deps_temp_* to deps. Three web test files (this one, lib/entities/menu-action.test.ts, lib/second-step/alt-methods.test.ts) each start a Vite dev server on one cache directory. 24 of 24 repeats passed; it can hit CI. Untried fix: a cacheDir per file. (2) pnpm pre-pr does not run the unit job, and nothing lints or parses a test file before a push: one unlinted test commit left a whole tests/db file unparsed until the gate.

### @team-lead — 2026-12-08

Add to this issue (seen during POLY-166, 2026-12-08): the weekly `renovate-check` run on `main` has failed three weeks running, last on 2026-12-07 (run 47880488339), with "report.json carries 1 problem entries: the lookup is not trustworthy". Find the problem entry and either fix the lookup or make the failure say which package it is.

### @team-lead — 2026-12-08

From POLY-110 (qa, 2026-12-09). The db test `sql` helper keeps one session per database, so a `SET ROLE` with no reset leaks into every later statement of the file. POLY-110's own file was fixed (`RESET ROLE` in a `finally`). Two older files use the same pattern and were not checked for relying on it: `tests/db/ledger-chain-verify.test.ts` lines 40 and 84, and `tests/db/ledger-mirror.test.ts` line 91. Check both; consider making the helper reset the role itself. The same helper blocks the event loop, which deadlocked two POLY-110 tests against an open transaction for 60 s; worth a note in the helper's header.

### @team-lead — 2026-12-09

From POLY-110's PR (#206, run 48252114561): the `image` job failed twice, then passed on the third attempt, with no code change. tests/infra/image/provision-db.test.ts builds tests/infra/provision/Dockerfile at test time (apt-get install of about a dozen packages) under box.ts's 240 s spawn timeout; both failures were `docker build … ETIMEDOUT`, and the passing attempt took 190 s where an earlier run took 60 s. Fix to consider: build the box once in a CI step with a retry and its own time limit, outside the tests' cap. Second item: tests/infra/backup/drill.test.ts and ledger-check.test.ts type the guard-trigger count into expected sentences (56, now 100); derive it from restore-lib.sh's LEDGER_TRIGGERS so a new trigger changes one place.

### @team-lead — 2026-12-09

From the Mac Mini move (2026-12-09). (1) `scripts/cairn/check_dist_freshness.py` fails with a Node stack trace ("Cannot find module .../vite/bin/vite.js") when `scripts/cairn/dashboard/node_modules` is absent, which reads as a stale dist; it should say to run `npm ci --ignore-scripts` in `scripts/cairn/dashboard` (or `scripts/setup-dev-machine.sh`). The dashboard has its own lockfile outside the pnpm workspace, so `pnpm install` never fills it. (2) `scripts/setup-dev-machine.sh` and `scripts/port-to-mini.sh` are now tracked; neither has a test, and the port script's ssh-agent step has not been run end to end.

### @team-lead — 2026-12-09

From POLY-110's db gate (qa, 2026-12-09; placed at the temp sweep). The db suite-time delta for POLY-110 was never measured: no same-day control on main was run, so the change against the CI cap (660 of 900 s before the build, tell at 720 s) is unknown. Local whole-`tests/db` times on the laptop: 129 files, 770 s on the first run and 503 s and 492 s later. Belongs with this issue's same-day median item.

### @team-lead — 2026-12-09

From seceng's delta review on POLY-185 (2026-12-09, non-blocking): in `apps/web/src/hooks.server.remote.test.ts` the signed-in case names `/sign-in`, a public path, so a misplaced refusal fails on the public-path check and never on the case's own `withSession` assertion. Add a signed-in case naming a gated path (`/dashboard`). Nothing is unpinned today.

### @team-lead — 2026-12-10

From POLY-65 (PR #216), four items. (1) The backup suite (tests/infra/vitest.backup.config.ts) cannot run on the Mac under Colima: Postgres initdb fails with "could not change permissions of directory /var/lib/postgresql/data" on the bind mount, so it is in no local gate; its stale ledger seed reached CI red (run 48502962858). Either make it runnable locally or name it in the gate list as CI-only, and have a chart or seed change trigger a read of tests/infra/backup/ledger-seed.ts. (2) pnpm pre-pr's actionlint step fails on this Mac on shellcheck SC2337 (grep -q in a pipe under pipefail) at build.yml:291, 330, ci.yml:136, 187 and release.yml:42, 114; CI pins an older shellcheck and passes. Fix the lines or pin the local version. (3) tests/db/chart-provider-category.test.ts S14 parity ran 144 s against the 120 s cap on CI (run 48506062905) as 12,000 single inserts; rewritten to one statement at d7624065. A per-row loop over a large range is the shape to look for in review. (4) CI db job: 872 s on PR #216's green run against 751 s on POLY-192's full run the same day; one run each, needs a control before it is called growth.

### @team-lead — 2026-12-10

From POLY-210 (2026-12-10): the CI `db` job hit its 15-minute cap on PR #218 (cancelled with 152 parallel files passed, serial group not started; POLY-65's ran 14:32). The Principal raised the cap to 25 in that PR as a stopgap. Split the db battery into two parallel CI jobs (or shards) so each runs under 10 minutes, then bring the cap back down. Until then every PR's CI is bounded by this job.

### @team-lead — 2026-12-11

The db job split (the "same-day median" item under Left open and the comment of 2026-12-10) moved to its own issue, POLY-214, on the Principal's word (2026-12-11). The rest of this umbrella stays here.

### @team-lead — 2026-12-14

**Follow-up from the POLY-219 and POLY-222 walks (placed at the 2026-12-15 temp sweep):** the Principal's seeded walk app has now been started twice by hand from an uncommitted variant of `apps/web/tests/e2e/serve.ts`. The variant is one added line after the review users are made, which writes each review user's throwaway TOTP secret and backup codes to a secrets file so a person can pass the MFA step:

    writeSecret(`rev-${key}-mfa.json`, { secret: f.secret, backupCodes: f.backupCodes });

Run as `E2E_PORT=<port> node tests/e2e/serve.ts` from `apps/web` (needs the container slot; the sign-in service listens on port + 1000; password for the review users is the e2e fixture's). Done twice, so it should become a tracked option (an env flag on `serve.ts`, or a `/walk-app` skill) instead of a hand edit that has to be discarded from a worktree afterwards. seceng confirms the flag cannot be set in CI or on a deployed stack.

### @team-lead — 2026-12-15

From POLY-218: (1) custodial-create.spec.ts:270 failed once in a whole local e2e run at 7c974890 and passed in CI on e7077903; suspected hydration race, unproven. (2) Lesson for e2e layout asserts: assert an element's position against its neighbours, not its width; the width assert passed while a label wrapped onto six lines. (3) The push build on main for ea4098d5 failed in the siblings job on a ghcr.io blob upload (400 Bad Request), a docs-only commit; one occurrence.

### @team-lead — 2026-12-15

From POLY-215, two tooling follow-ups. (1) Restore drill: a generic check that the migration record matches the schema's head. DR9 cross-checks only 0058; a record lowered to 59 hides a missing `ledger_account_46_contra`. Seceng ruled that gap bounded (the side CHECK then refuses every contra change, so it fails closed); the generic check belongs here. (2) A migration that adds a trigger or a definer function touches standing lists that no single place names: `infra/backup/restore-lib.sh`, `infra/postgres/gate-check.sql`, `packages/ledger/export/lists.json`, `packages/db/sql/definers.json`, the trigger-to-table map in `tests/db/ledger-numbering.test.ts`, the `@poly/ledger` export pin, and the drill-sc7 world builder. Four of these surfaced only as reds; write the list down once (ARCH or a test that names them).

### @team-lead — 2026-12-15

Two tooling follow-ups, 2026-12-16:
1. From POLY-209 (Addendum 2 point 2): 50 test fixtures create a Trust or Business with their own SQL or API call, and each had to be edited to name the `bare` template. One shared fixture helper for creating an entity would make the next such change one edit.
2. `process/cairn/metrics/` in the main checkout is a plain folder, no longer a worktree of the `metrics` branch (last synced 2026-12-09, bedfc2c6). `/finish-feature` then skips the sync without saying so, and the numbers since then exist on one machine only. To do: re-attach the worktree, merge the local lines in (union, no duplicates), push, and make the skill print a warning when the folder is not a worktree.

### @team-lead — 2026-12-15

Two test-harness findings from POLY-209, 2026-12-16:
1. `apps/web/tests/e2e/client-address.ts` gives each Playwright worker index 4096 addresses of a /15, so 32 indexes. A worker restarts with a new index after each failure, so a run with more than about 31 reds turns every later test red with "address outside the 198.18.0.0/15 range" (26 of 57 reds in one run). A smaller stride fixes it. `parallelIndex` does not: a restarted worker would reuse addresses that already spent their rate limit.
2. CI run 49716897884, `cairn` job: test_otel_receiver_hardening.py `test_a_spawn_that_never_binds_is_reported_distinctly_from_a_held_port` failed once (`--status` returned 0). Likely a race, not proven: the test frees the held port before it asks for the status, and a slow child may bind then. Asking while the port is still held would close it.

### @team-lead — 2026-12-16

From POLY-234 and POLY-212, 2026-12-16:
1. `rclone` is built from source in `infra/backup/tools.Dockerfile`, because release v1.76.1 still has `golang.org/x/net` v0.62.0. It runs in the image job, each backup shard and `build.yml`, about 55 s each on the Mac. Go back to the release zip when a release carries x/net 0.64.0 and Go 1.27.5 or later. The image job took 8 min 45 s of its 20-minute cap.
2. Token costs look misfiled when two loops run side by side: POLY-212f (the whole move dialog) shows $0.60 and POLY-206e $38. Check how the receiver picks the issue for a teammate whose loop is not the one checked out in the main folder.

### @team-lead — 2026-12-16

From POLY-225 (2026-12-16):
- tests/db/offers-signup.test.ts, the SC 7.3 owner case, failed once with step_up_required in a full local tests/db run and passed alone. Not expiry: the file took 12.9 s against a 300 s window. Cause unknown; watch for it in CI.
- process/cairn/metrics is not a linked worktree on the Mac Mini, so finish-feature skips the metrics push; nothing has been pushed there since 2026-12-08.
- Docker Hub refused the hosted runners' shared login on 2026-12-16 (about 20:15 to 21:35 UTC, actions/runner-images#15549): three CI runs failed. A fallback registry for the base images is worth weighing if it returns.

### @team-lead — 2026-12-16

2026-12-17, two notes.

1. The metrics folder on the Mac Mini was reconnected to the `metrics` branch with `ensure_metrics_worktree.py`, and every record kept locally since 2026-12-09 is on origin (b23fe250). Still to do here: `/finish-feature` says so when the folder is not a worktree. Likely cause, not proven: the SessionStart hooks run side by side, so the receiver recreates the folder while the script has it moved aside, `git worktree add` refuses, and the hook sends its errors to /dev/null. Run the two in turn and keep the error.
2. From POLY-189: `test_print_pdf_cleanup` failed once in run 47799009252 (DevTools endpoint, 20 s); a second time makes it a class. The staging runbook's Docker dry-run needs sudo on the simulated install (INFRA §8, if the step is written there).

### @team-lead — 2026-12-19

Item 2 (test_otel_receiver_hardening never-binds race) was fixed in POLY-256 at 8d8fd2877 after it failed twice in run 50533554311; cause confirmed by a planted slow child.

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-187-ci-and-test-follow-ups-3`. First step, under the Principal's POLY-D grant of 2026-12-20: devops-engineer's inventory of every item in the body and the comments against the tree (met / build now / needs a decision / stays filed), in `process/cairn/reviews/POLY-187/inventory.md`. The lead cuts the loop's scope from it; nothing is built before that.
