# POLY-256 criterion 1: chromium shard times on three shards (qa-engineer, 2026-12-19)

**Runs measured.** PR #266's own `pull_request` runs skip the e2e job (a ci.yml-only change sets no `e2e` output), so
by the lead's ruling the three runs are three consecutive green `workflow_dispatch` full runs on this branch (empty base,
every output true, e2e step without `--affected`). Minutes are completedAt − startedAt from `gh run view <id> --json jobs`.

**Lines.** The Playwright step's cap is 10 min; the leg guard (`infra/ci/budgets.json` `e2eLeg`: cap 600 s, warn 0.6,
fail 0.8) warns past 6.0 min and fails the job past **8.0 min**. Target: no chromium step above **5.6 min** (70% of 8.0).
Job cap 15 min.

**Coverage.** Each shard's log prints `Running N tests ... shard k of 3` and `N passed`. The test ids are read from the
list reporter's `[chromium] › file:line:col › title` lines, the duration suffix stripped. Baseline: the last green
two-shard run, 50453062113 (PR #265, dece7a8e6): 343 + 320 = 663. No file under `apps/web/tests` or
`apps/web/playwright.config.ts` changed between dece7a8e6 and this branch, so the expected total is 663.

| Run (sha) | chromium-1 tests / step / job | chromium-2 tests / step / job | chromium-3 tests / step / job | Sum | Same ids as baseline, none twice | rate-limit step |
|---|---|---|---|---|---|---|
| 50529239314 (fed24fab3) | 221 / 4.33 / 5.12 | 227 / 5.28 / 6.05 | 215 / **5.42** / 6.18 | 663 | yes (663 unique, set equal to 50453062113) | 1.92 |

Before (POLY-221, two shards): chromium-2's step ran 6.4–7.4 min, chromium-1's 4.8–5.9 min.

**Why four shards.** On three shards chromium-3's step ran 5.42 min, 97% of the 5.6-min target, too thin to hold on a
slower runner. The lead ruled four shards (devops-256, 9e94fc445) and restarted the three measuring runs on that layout.

## Four shards: the three measuring runs

| Run (sha, event) | chromium-1 tests / step / job | chromium-2 | chromium-3 | chromium-4 | Sum | Same ids as baseline, none twice | rate-limit step |
|---|---|---|---|---|---|---|---|
| 50530773298 (9e94fc445, pull_request) | 190 / 3.95 / 4.67 | 153 / 4.17 / 5.02 | 158 / **4.45** / 5.13 | 162 / 4.18 / 5.00 | 663 | yes (663 unique, 0 diff lines) | 2.35 |
| 50532165590 (9e94fc445, workflow_dispatch) | 190 / 3.37 / 4.02 | 153 / 4.05 / 4.90 | 158 / **4.93** / 5.78 | 162 / 3.85 / 4.52 | 663 | yes (663 unique, 0 diff lines) | 2.60 |
| 50533554311 attempt 1 (9e94fc445, workflow_dispatch) | 190 / 4.48 / 5.20 | 153 / 3.25 / 3.80 | 158 / **4.52** / 5.20 | 162 / 4.22 / 4.90 | 663 | yes (663 unique, 0 diff lines) | 1.97 |

Run 50533554311 was red in the `cairn` job, not in e2e: every e2e leg was green. The cause is unrelated to the shards, a
race in `scripts/cairn/tests/test_otel_receiver_hardening.py` (the never-binds test released the held port before a slow
child had tried to bind; test only, fixed at 8d8fd2877). By the lead's ruling the run counts as the third reading for
criterion 1, which is the chromium step time with every e2e leg green. The PR's closing CI run is a fourth reading, in the PR body.

**Result.** Highest chromium step on four shards: 4.93 min (chromium-3, 50532165590), 88% of the 5.6-min
target and 62% of the 8.0-min fail line. Every run held 663 chromium tests, each once, the same set as the two-shard baseline.

Criterion 1 holds: on three consecutive runs of the four-shard layout no chromium step passed 5.6 min.
