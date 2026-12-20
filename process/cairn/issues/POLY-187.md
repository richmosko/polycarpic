---
id: POLY-187
title: CI and test follow-ups 3
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [packages/**, apps/**, tests/**, scripts/**, infra/**, .github/workflows/**, .claude/skills/**, layers.json, eslint.config.js, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, .dockerignore, Dockerfile, docs/INFRA/**, process/WORKFLOW.md, process/cairn/reviews/POLY-187/**, process/cairn/issues/**]
labels: [ci, tooling]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/274
created: 2026-12-03
updated: 2026-12-20
---

Items moved out of POLY-184 when its scope was set (Principal, 2026-12-03): the local test harness, and the items left open. None blocks a feature. Evidence: `process/cairn/reviews/POLY-143/inventory-qa.md` and `inventory-devops.md`.

## Acceptance criteria

Cut on 2026-12-20 from `process/cairn/reviews/POLY-187/inventory.md`; row numbers are that table's. The earlier checklists are in the git history of this file, and every row of them is in the inventory with its state.

- [x] Row 2: the host-psql fallback checks for psql >= 16 or is removed. Proof: the check (global-setup since POLY-147) is now `tests/db/helpers/psql-version.ts`, pinned by stand-in psql cases in `tests/ci/db-harness.test.ts` (14 and 15 refused, 16-18 admitted, missing or failing refused); plants red: bound 14, exit status ignored, call removed. The old parse read `16beta1` as 1; fixed.
- [x] Row 7: `infra/ci/*` no longer ships in the runtime image beyond what the app runs; seceng has read the diff. — Dockerfile `rm -rf /app/infra` (a7f1c2e67); test in `release-bundle.test.ts`; `build.yml` rescan now reads `/release/infra/release/images.env`
- [x] Row 10 (F11): pre-pr checks the image id its own build step produced. — `infra/ci/pre-pr.mjs` checks the id its build produced; `tests/ci/pre-pr-image-id.test.ts`
- [x] Row 11 (F14): the layers covering step is matched on one line, and the test fixture carries the real step body. — one-line match in `pre-pr.mjs`; fixture carries the real two-line body; red on the old matcher (2 failed), green now
- [x] Row 12: the `lint` job has at least 50% headroom over its normal run, or is split. — lint cap 15 min (7 m 51 s normal, +91%); `ci-workflow.test.ts` pins it
- [x] Row 13: a test makes the provision build time out first and shows the retry. Proof: `tests/infra/provision/build-retry.test.ts` (no Docker) runs a stand-in builder past a 300 ms spawn limit: Node's own ETIMEDOUT, then a second attempt; both timed out, one non-timeout failure, one success each pinned. Plants red: retry removed (2 cases), every failure retried (1). `box.ts` builds through `build-retry.ts`.
- [x] Row 14 (sweep): every elapsed-time assertion under `scripts/cairn/tests/` and `tests/` has 10x over its measured figure or is replaced by a count of work. Proof: `process/cairn/reviews/POLY-187/row14-timing.md`, every assertion with its bound, figure and margin: 9 changed (2 to counts of work, 1 to look counts, 6 widened to 10x or more), the rest already 10x or more, and the bands and criteria kept (timer and deadline values, S-8, POLY-63 c10, POLY-225 SC6) with slack over overhead of 40x or more. Plants red: the serial origin lookups, the stock poll interval.
- [x] Row 15: the self-stop margin figure goes where a script can collect it, or the line is dropped. Dropped: `run_tests.py` drops a pass's stderr and `gh` cannot read a job summary, so it reached no one; the figures stay in the assertion's failure message. 37 of 37 pass.
- [x] Row 16: `/finish-feature` says what to do when the metrics folder is not a worktree; the hook line for the Principal is written down. — skill warns and says what to do; the hook line is in `process/cairn/reviews/POLY-187/settings-line.md`
- [x] Row 18: the gitleaks "leading v" test no longer sits at its time limit on the Mac. Proof: one pre-pr run per version case (`it.each`); 1759 ms for four runs became 451 ms at most per case, 11x under vitest's 5 s default (the config's 30 s is 66x). Plants red: the v kept (one case), every v removed (one case).
- [x] Row 23: the weekly `renovate-check` failure is diagnosed, and fixed or made to name the package. — diagnosed by instrumenting: the failure now names each problem entry (red first); cause shown by the next weekly run
- [x] Row 24: the two older db files reset their role; the `sql` helper's header warns of the session and the blocked event loop. Neither relied on a leaked role: both send SET ROLE through `helpers/pg.ts` `must`, a fresh psql per call (never `helpers/sql.ts`, per the git log), so the role ended with the call. `RESET ROLE` added in the same call; the header carries both traps. Both files green (tests/db run, 2026-12-20).
- [x] Row 27: `check_dist_freshness.py` says to install the dashboard's packages when they are absent. — `check_dist_freshness.py` names `npm ci --ignore-scripts`; red first
- [x] Row 30: the signed-in case of `hooks.server.remote.test.ts` names a gated path. Proof: a signed-in `/dashboard` case; with the remote refusal moved below the session read it fails on its own `withSession` assertion. 8 of 8 green.
- [x] Row 42: the e2e worker address stride has a test at its edge. Proof: stride 1024 (128 indexes, about 127 reds a run survives, was 32); a test n beyond the stride is refused instead of taking the next index's address (at 4096, `addressFor(0, 4096)` equalled `addressFor(1, 0)`). The edge test is red on the parent (2 cases) and on a dropped n check.
- [x] Row 52: the comment in `token-chart-logic.ts` states the milestone order, with the dashboard output rebuilt. — comment states the board's order (POLY-231); dist rebuilt byte-identical
- [x] Rows 4 and 31: WORKFLOW names the browser-suite runner per stage and the backup suite as CI-only. — `process/WORKFLOW.md` pre-PR gate, two bullets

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

### @team-lead — 2026-12-20

Scope cut from the inventory (`process/cairn/reviews/POLY-187/inventory.md` @ 0a744369d), under the Principal's POLY-D grant of 2026-12-20. One Light loop, two builders with disjoint files, one PR. This issue closes on these rows; the acceptance list in the body is replaced by them.

- devops-engineer: rows 7, 10, 11, 12, 16 (skill text only), 23 (diagnose first), 27, 51, 52, and the texts for rows 4 and 31.
- qa-engineer (POLY-187a): rows 2, 13, 14 (the sweep of elapsed-time assertions only), 15, 18, 24, 30, 42.
- Row 7 changes what ships in the runtime image: seceng reads that diff before the PR.

Decisions:
- Row 4: WORKFLOW names one runner of the browser suite per stage (qa at tests-red and build-green, the lead at finish).
- Rows 8 and 51: the Compose pin stays 5.7.1; `scripts/setup-dev-machine.sh` installs the pinned release beside Docker's, as CI does. The pin itself is not moved.
- Row 31: the backup container suite is named CI-only in the gate list, with the rule that a chart or seed change reads `ledger-seed.ts`.
- Row 16: the hook line in `.claude/settings.json` is the Principal's own commit; the builder writes the exact line into the review folder and changes only the skill.
- Moved out: rows 45, 35 and row 14's pool measurement to POLY-265; rows 1, 5, 40, 41 and every watch row to POLY-266.

### @team-lead — 2026-12-20

Builder notes for devops-engineer's rows (Light tier; CI is the check, the lead reads the diff):
- Per row: change the test with the code, show a new test red first where a red is possible, tick the row's criterion with its proof.
- Row 7: report the sha of the Dockerfile change alone; the lead sends that diff to seceng before the PR.
- Row 16: write the exact `.claude/settings.json` hook line the Principal would commit into `process/cairn/reviews/POLY-187/settings-line.md`; settings.json itself is not edited.
- Row 23: read the failing run with `gh` first; if the fix is not small, make the failure name the package and stop there.
- Row 12: prefer headroom over a split unless the numbers say otherwise; state INFRA's text if INFRA names the cap.
- Rows 4 and 31: WORKFLOW texts; send them to the lead if the file is refused.
- qa-engineer-187's files (rows 2, 13, 14 sweep, 15, 18, 24, 30, 42) are not touched; settle any overlap with qa directly.
- CI runs on a PR or a dispatch, never on a push: batch pushes, one dispatch at a time, tell qa before dispatching. The lead opens the PR.

### @team-lead — 2026-12-20

Lead decisions, 2026-12-20: (1) paths now include `.claude/skills/**` for row 16. (2) Row 51 moves to POLY-266 with what was found: the teammate's download of shellcheck 0.9.0 was refused by auto mode and is not to be fetched another way, and the Compose plugin search order makes the install unsafe to write blind. (3) Row 52 stands: `main` is merged into this branch, POLY-231 merged today as PR #271, and `tokens.py` now carries the milestone order, so the TypeScript comment is stale against it.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/274. Closes when it merges.
