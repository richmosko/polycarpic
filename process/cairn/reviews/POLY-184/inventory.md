---
kind: finding
issue: POLY-184
author: devops-engineer
---

# POLY-184 inventory (groups A and B) against the tree

Read only: nothing built, no container or image started. Tree at 57434514. Timings from `gh run view` of runs 47200667417 (dispatch, full, green), 47204902391 (POLY-143 PR run) and 47218160628 (POLY-186 PR). Runs 47233911860 and 47207894752 returned HTTP 502 for their job lists on every try; the three above stand in. Sizes: S under an hour, M a few hours, L more.

## A. Catch CI failures locally

| # | item | status | where | build plan | size |
|---|---|---|---|---|---|
| A1 | pre-pr builds the image and runs `image.sh check`, or says by name it did not | build now | `infra/ci/pre-pr.mjs:387-391` (`later` list already names "image" as left to CI; no build) | Add an opt-in `--image` flag: `image.sh build` then `image.sh check` with `EXPECTED_ROUTES` from `auth-route-count.mjs`, in the clean checkout; without the flag the final line says "image build and check NOT run" by name whenever the image key is on. Needs docker and about 30 s to 4 min locally; a container step, so one-at-a-time rule applies. seceng condition: local build, no push, no cache reuse beyond what `image.sh` already does | M |
| A2 | check compares setup steps of every workflow calling a shared `infra/ci` script | build now | `tests/ci/shared-script-setup.test.ts:61-76` (`setupViolations`) already walks every job of one workflow object | Run `setupViolations` over every `.github/workflows/*.yml` (today only the two or three it is pointed at) and every script, not `image.sh` only; state in the test header which scripts are exempt. Mostly a loop plus fixtures | S |
| A3 | tests that read a changed file by name run | build now | none today; `pre-pr.mjs` runs lint/cairn/guard only | Add a pre-pr step: from the diff, `git grep -l` the changed paths in `tests/` (quoted file names, `readFileSync` targets), run those files by name with the touched-module config. Can run vitest only (no container); a hit that needs a container is listed as "not run", by name | M |
| A4 | `/finish-feature` skips the cairn suite when pre-pr was green on the same sha | build now (Principal agreed) | `.claude/skills/finish-feature/SKILL.md:32-33`; text pinned by `tests/workflow/test_poly79_skill_and_brief_text.py` | pre-pr writes a green record (sha, tree clean, date) to a file the skill reads; skill skips only if sha == HEAD and the tree is clean. Red test first (qa). Binding to the sha is seceng's condition: a record that can be forged by a stale file is the risk | M |
| A5 | ESLint covers `tests/ci` and `tests/db` | build now | `package.json:10` (`eslint packages apps scripts/layers`); `eslint.config.js:13` | Add `tests/ci tests/db` to the script and a config block; expect a first-run list of existing violations to fix or scope-disable per rule (unmeasured count) | S to M |
| A6 | `web-server-limits.test.ts` builds `@poly/web` or fails by name | build now | `tests/db/web-server-limits.test.ts:68` reads `apps/web/build/client/...` with no guard | Check `existsSync` of the build in a `beforeAll`; fail with "run pnpm --filter @poly/web build" by name. Failing by name is smaller and does not add a build to a db test | S |
| A7 | `POLY-150/build-review.md` line 157 no longer quotes a dummy secret | build now | line 157 holds the dummy value in backticks (the finding is in section 7) | Replace by a description in words; gitleaks fingerprint already ignored by hash, so the ignore stays untouched (no new ignore) | S |
| A8 | `slot-waits.mjs` line 2 usage comment shows three arguments | build now | `infra/ci/slot-waits.mjs:2` shows two (`<slot-waits.jsonl> <expected-waits.json>`) | Read the script's argv handling to name the third; edit the comment | S |
| A9 | test pins that pre-pr's `full log:` line sits inside each failed step's own section | build now | `tests/ci/pre-pr.test.ts:182` pins the log file's content, not the line's place; `pre-pr.mjs:379` prints it right after the step header | New test over a two-failure run: the line follows its own header and precedes the next | S |
| A10 | WORKFLOW's CI-dispatch note says a second dispatch cancels the first | build now | `process/WORKFLOW.md:110-111` (gate=light/full dispatch lines); no cancel wording | One sentence added; the concurrency group in `ci.yml` is the source, verify before wording | S |

## B. Shorter CI runs

### Where the time goes (seconds)

| job (run) | whole | build image | derivatives build | container tests | backup tests | real deploy |
|---|---|---|---|---|---|---|
| image (47200667417, backup key on) | 867 | 29 | 111 | 273 | 384 | n/a |
| image (47204902391) | 483 | 33 | 112 | 278 | skipped | n/a |
| image (47218160628) | 460 | 31 | 99 | 276 | skipped | n/a |
| deploy-real (47200667417) | 707 | 24 | 82 | n/a | n/a | 571 |
| deploy-real (47204902391) | 885 | 66 (+71 install) | 130 | n/a | n/a | 600 |
| deploy-real (47218160628) | 714 | 26 | 89 | n/a | n/a | 580 |

The 867 s figure in the issue is the run with the backup key on; without it the job is 460 to 483 s. The remaining image-job steps (install, Trivy installs and scans, tools image build with `--no-cache --pull`) are each under 20 s in these runs except where noted above; Trivy scans were not individually over my 20 s print cut.

### B1 image job

- Backup, uploader, restore and drill tests (384 s) run only on the backup key. They hold 44% of the long run. Cut options: **(a)** a parallel job for the backup tests (`needs: changes`, own install and build of the one image they use): wall time drops from 867 to about the max of the two (about 500), costs one more runner's setup (about 150 s billed) and keeps every check. Nothing stops being checked. **(b)** None other without dropping a check.
- Derivatives build (about 100 s) is also built in deploy-real (82 to 130 s). A shared build artifact, or a registry cache, is item B3.
- Container tests, 275 s: unmeasured inside (vitest per-file lines exist in the log, not read). I propose reading them before any cut.
- Cut that stops a check: dropping `--no-cache --pull` on the tools image and the app image in `image.sh build` stops proving a clean rebuild with the freshest base on every PR; the privileged `build.yml` job keeps it. Needs seceng, then the Principal.

### B2 deploy-real

Per `process/cairn/reviews/POLY-143/deploy-real.md`: 266 s of the 600 s is one required wait (120 s health window, floor pinned by B6), 124 s two kill/restore cases, 213 s first deploy and others. Remaining realistic cuts: the image derivative build shared with the image job (about 80 to 110 s), and a parallel split rejected there (almost no gain). The window cut (100 to 190 s) removes a production rollback-window assertion: **needs a decision** (seceng, architect, Principal). My recommendation is the same as POLY-143's: record "leave it" for the step, do B3 for the build part. deploy-real is on the critical path only when deploy files change.

### B3 Buildx cache for the image jobs

Not in the tree: `image.sh build` is `docker build --no-cache --pull` (`infra/ci/image.sh:38`), used by `ci.yml` image and deploy-real, and no `docker/build-push-action` or cache is configured. A cache would end the `--no-cache` in these two jobs only (`build.yml` keeps its own). What stops being checked: a cold, from-scratch build with the freshest base layers on every PR, and a poisoned or stale cache could carry a layer into the scan target. A PR-writable cache is the exposure; seceng sets the condition (cache key bound to Dockerfile and lockfile hashes, no cross-branch restore from forks, scan still runs on the built image). It needs the Principal's word. Payoff is bounded: the app image builds in 24 to 66 s; the derivatives about 80 to 130 s, so a cache saves about 100 s per job, 200 s per full run, on runs that touch the image and deploy keys. M, and it needs a new action pin (supply-chain review).

### B4 limit-tests e2e leg (the `rate-limit` leg)

Leg total 43 to 139 s over the three runs (noise is large: 139, 92, 43). The listed steps are checkout 15 to 16 s, node 10 s, pnpm 6 s, and the one e2e step 54 to 92 s that holds web build and the three tests together; the log has not been read to split them. Build plan: read that step's log for the three tests' own times and the build time; if the build (not cached per leg) dominates, share one built `apps/web` between legs through a Turbo cache entry or an artifact (checks unchanged). If the three tests dominate, explain by the limiter windows they must wait out (they are limit tests). The 138 s in the issue is one slow run; the median of mine is about 90 s. S for the measurement; the cut size is unknown until then.

## Findings to carry

1. A1 and A4 touch the same new thing (a pre-pr green record bound to sha); build them in one design, seceng reads the record format first.
2. The two real wins in B are the backup tests as a parallel job (about 380 s off the long run, no check lost) and a shared derivative build (about 100 s, cache needs a ruling); deploy-real's 600 s is mostly required waits.
3. Items that remove or narrow a check: B3 (the no-cache), B2 window cut, image.sh `--no-cache --pull` drop. None is built before seceng's review and the Principal's word.

## Not measured

Per-test times inside the container-test step and the limit leg's build time; billed minutes; the 502 runs. Nothing here was run locally.

## Log reads (added after the lead's decisions)

Container-test step, `image` job, run 47200667417 (vitest per-file times, the files run one after the other: the 10 files sum to the 271.6 s run duration). Largest first: `caddy-compose-edge` 96.9 s (one case 50.6 s: "stays up 30 s" plus health), `caddy-edge` 42.8 s (27 tests; the stopped-upstream case 22.6 s), `provision-db` 59.1 s, `postgres` 29.3 s, `caddy` 20.9 s, `provision-db-create` 17.3 s; four files under 3 s. The 30 s stay-up window and 502 waits are real waits. Backup step, same run (7 files, 382 s): `drill` 112.5 s, `uploader` 61.7 s, `restore` 60.8 s, `backup` 53.8 s, `roundtrip` 26.4 s; the other two files were not in the print. Files cannot be run in parallel inside one job (fixed container subnets collide), so the only parallelism that costs no check is a separate job: that is B1 option (a). Within the backup step the largest file alone is 112 s, so a three-way job split would reach about 150 s; the two-job split is about 500 s whole for the long run.

Limit leg (`rate-limit`), run 47204902391 (131 s whole): checkout 15 s, Node 10 s, pnpm 6 s, install 2 s; the Playwright browser download 28 s (cache miss that run; run 47200667417 hit the cache, 5 s); then the e2e step: Playwright starts at 21:18:33, the web server prints its first line 26 s later (`auth.hash_unadmitted`), tests start 29 s after that (55 s of server start and hash admission), and the three tests report 57.7 s for the whole of `playwright test`, so the tests themselves are about 3 s of it. So the leg's setup, not its tests, is the cost: about 55 s of server start and about 28 s of browser download on a cache miss. The server start belongs to the limit-leg's own config (the web server is the thing under test), so a cut is a startup-time change in `apps/web` or its Playwright config, which I would measure on a branch before proposing. Nothing to cut in the workflow itself except the browser-cache miss (a cache key matter, not a check).

## B4 decision (explain and leave)

The limit leg's cost is the web server start before the tests (about 55 s: a first log line 26 s after Playwright starts, tests starting 29 s later; the three tests are about 3 s). The server and its sign-in hash admission are what the limit tests measure, so cutting the start means changing `apps/web` or its Playwright config, which this loop does not do. The 28 s browser download shows only on a Playwright-cache miss; the cache key is already the lockfile hash (`ci.yml`, "Cache Playwright browsers"), so a miss follows a lockfile change and there is no key to fix. Nothing in the workflow is changed for B4.
