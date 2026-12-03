---
kind: finding
issue: POLY-143
author: devops-engineer
---

# Where CI time-to-closure goes (last 10 merged feature PRs, 2026-11-30 to 2026-12-03)

**Summary (shares of summed wall time: first CI run start to last green end, 10 PRs, 1,380 min; the second figure leaves out PR #191, whose 616 min was waiting for the merge, and so is 666 min)**
- (a) One full run's length, the final green one: 9% (17%). A full run is 8 to 15 min; 10 PRs show 8 to 15.
- (b) Repeated runs from flakes: 2% (4%). Two cases only (#182 db port clash, #173 db port clash); 28 min.
- (c) Repeated runs from real failures: 15% (22%), 202 (145) min; plus 98 (85) min, 7% (13%), of green `workflow_dispatch` runs the author fires before opening the PR (a second full run of the same code).
- (d) Cancelled runs: 2% (4%), 32 (26) min. Pushing after opening a PR cancels the run in flight.
- (e) Waiting between runs: 66% (42%), 913 (278) min. It holds fix time after a red run, the pre-PR dispatch cycle, and the wait for merge (#191: 616 min between the last full green and the re-run after main moved; #176: 49 min).
- The job that sets one run's length: `deploy-real` (747 to 761 s, "Real deploy" step 595 to 605 s) whenever it runs; when it does not, `db` (456 to 556 s) with `e2e chromium-1` (459 to 563 s) next. `lint` reached 469 s on the one run that ran the CI-script suite.

Method: `gh pr list --state merged`, `gh run list --workflow ci.yml --branch`, `gh run view --json jobs`, `--log-failed` for causes. Runs overlap, so the class minutes can add to more than the covered time. "Real" and "flake" are my reading of the failed step; where unsure I say so.

## A. Per PR

Wall = first CI run start (including pre-PR dispatch runs) to last green end. R = real fail, F = flake, C = cancelled, g = extra green full run, T = short re-run after main moved (30 to 60 s; the tracker-only run the strict check wants).

| PR | wall | runs | R | F | C | g | T | PR open to merge | causes of the failed runs |
|---|---|---|---|---|---|---|---|---|---|
| 191 (POLY-79) | 714 min | 8 | 4 | 0 | 1 | 1 | 1 | 637 min | four `cairn` Python suite failures at 13 to 15 min each: `test_poly79_skill_and_brief_text.py` `LeadCommitsFromMainCheckoutTests.test_merge_pr_says_it` (run 47034065607, 48 failures and 29 errors in 8 files); `test_cairn_test_boundary.py` `test_every_flagged_file_is_in_ledger_tests_or_pass_through` (run 47040253488, `test_hook_pre_push.py`); the two between: same job and step, test names not read |
| 189 (POLY-183) | 15 | 2 | 0 | 0 | 0 | 0 | 1 | 15 | none |
| 187 (POLY-181) | 16 | 5 | 0 | 0 | 3 | 0 | 1 | 17 | none (three cancelled by pushes within 4 min of opening) |
| 182 (POLY-177) | 72 | 6 | 1 | 1 | 1 | 1 | 1 | 16 | R run 46801085869: `lint` Types exit 2, and two e2e legs ("light: the drawn blue, not the plain label ink", `shell-phone.spec.ts` area). F run 46802904931: `db` `tests/db/auth-service-main.test.ts` "database lost under the auth service" `EADDRINUSE 0.0.0.0:42676`; the same run also shows an `offers.test.ts` POLY-177 0032 search_path assertion, so I read it as mixed (the next run passed with no change I could see) |
| 180 (POLY-134) | 54 | 5 | 0 | 0 | 2 | 1 | 1 | 15 | none failed (one dispatch cancelled by the next) |
| 178 (POLY-133) | 101 | 8 | 4 | 0 | 1 | 1 | 1 | 15 | run 46759908927: `e2e` step hit the 10-min cap (172 tests on one runner); runs 46763628679 and 46766054333: `lint` Infra lint fixtures, workflow job list `expected [ 'app','cairn','changes', …(8) ] to deeply equal …(7)` (the leg count); run 46768376123: GitHub jobs API returned HTTP 502, job causes unreadable |
| 176 (POLY-174) | 257 | 13 | 3 | 0 | 6 | 2 | 1 | 74 | run 46695255160 (5.9 min): `lint` layer map, `image` build, `db` preflight, `unit` per-package, `deploy-real`; run 46702265725: e2e `/dashboard` `toBeVisible` timeout 5000 ms, `image` Trivy scan, `db`; run 46712753510: `db` and e2e. Test names for the last two not read; I count them real, one of them may be a flake |
| 175 (POLY-129) | 44 | 5 | 2 | 0 | 1 | 0 | 1 | 35 | `lint` layer map ("web: its vitest tests run alone", `src/lib/second-step/alt-methods.test.ts` in a clean checkout) on runs 46599251426 and 46600561410; the second also `db` |
| 174 (POLY-91) | 77 | 4 | 1 | 0 | 1 | 0 | 1 | 62 | `db` `tests/db/enter-session-slide.test.ts` I3: migration journal cut at a fixed number ("not a hash-for-hash prefix") |
| 173 (POLY-172) | 30 | 5 | 0 | 1 | 1 | 1 | 1 | 24 | `db` job failed on attempt 1 of run 46461247455 (12.9 min), green on attempt 2 (8.5 min); the memory note and the 11-30 comment on POLY-143 name `auth-service-main.test.ts` `EADDRINUSE` (I did not read attempt 1's log) |

Number of runs counts every `ci.yml` run on the branch (dispatch and PR), not job reruns; #173 also carried one re-run attempt.

Totals: 59 runs; real-failure runs 15; flake runs 2 (plus one mixed counted as flake in #182); cancelled 17 (all of them within a minute or so of a push except two that ran 5 to 8 min, in #191, #176, #180).

## B. Per-job times, the five most recent runs with jobs (seconds; longest steps in brackets)

| run (PR) | length (created to last job end) | cairn | lint | unit | db | image | e2e chromium-1 | e2e chromium-2 | e2e rate-limit | deploy-real | provision |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 47044996717 (#191, cairn only change) | 8.2 min | 172 (suite 149) | 63 | skipped | skipped | skipped | skipped | skipped | skipped | skipped | skipped |
| 46838744448 (#187) | 10.5 min | 27 | 206 (Audit exemption guards 110, layer map 35) | 55 | 229 (battery 190) | 164 (build 135) | **563 (step 512)** | 237 (step 193) | 82 (step 54) | skipped | skipped |
| 46808101879 (#182) | 13.5 min | 20 | 221 (audit guards 118, layer map 40) | 63 | 496 (battery 458) | 71 | 491 (step 453) | 195 (step 170) | 107 (step 64) | **760 (Real deploy 599)** | skipped |
| 46790526575 (#180) | 13.6 min | 144 (suite 120) | 469 (CI scripts and workflow-structure 152, audit guards 138, infra lint fixtures 74) | 64 | 556 (battery 509) | 59 | 473 (step 445) | 204 (step 173) | 105 (step 57) | **761 (599 to 605)** | 309 (dry run 225) |
| 46774037774 (#178) | 13.6 min | 153 (suite 121) | 353 (CI scripts 108, audit guards 100, fixtures 54) | 71 | 501 (battery 462) | 370 (container tests 221) | 459 (step 433) | 185 (step 163) | 98 (step 64) | 747 (595) | 368 (dry run 266) |

Other jobs (changes, guard, app) are 6 to 38 s. Jobs queue 15 to 40 s after the run is created.

What the five show:
- The longest leg is `deploy-real` when it runs (it ran on 3 of the 4 full runs, whenever deploy files change), set by its one step "Real deploy" at about 600 s plus 100 s of image builds before it.
- Next is `db` (battery 190 s on #187 where little ran, 458 to 509 s on the full ones), then `e2e chromium-1`. `chromium-1` is 2.4 to 2.9 times `chromium-2` on every run; #187 reached 512 s of the 600 s cap.
- `lint` carries two items that cost over 100 s each: "Audit exemption guards" (100 to 138 s) and, when workflow files change, "CI scripts and workflow-structure suite" (108 to 152 s). `cairn` is 120 to 149 s of suite when scripts/cairn changes.
- The `e2e` legs and `deploy-real` run alongside `db`, so cutting `db` alone moves a full run by about 2 min (to the next leg); cutting `deploy-real` and `db` together by about 4 min (to `chromium-1`).

## C. Not measured
- Whether the gaps (913 min) were author fix time, lead delay, or teammates queueing; the API gives no such split. The only clean ones are the post-green gaps (#191 616 min, #176 49 min).
- Failing test names for runs 46702265725, 46712753510, 46695255160, the middle two #191 runs and the #173 attempt-1 log (not read); run 46768376123 (HTTP 502 from the jobs API).
- Whether #182's second failure was the port flake or a real assertion: both show in one run.
- GitHub billed minutes; the post-merge `build.yml` runs on main; PR runs of the docs-only PRs; the waiting between a green PR and the lead's merge, except as above.
- Runs on a PR branch that were not on `ci.yml` (none seen).
