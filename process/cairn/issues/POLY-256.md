---
id: POLY-256
title: CI: chromium shard 2 headroom
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: []
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/266
created: 2026-12-18
updated: 2026-12-19
---

From POLY-221 (qa-221, reviews/POLY-221/suite-times.md): the chromium-2 CI step runs 6.4 to 7.4 min, 92% of its 8-minute leg-guard line. Split it into a third shard or rebalance, with devops-engineer. Also read the tests/db whole battery trend: 727 s at POLY-204, 762 s at POLY-196, 815 s at POLY-221 against a 900 s local cap (CI runs it in three shards against 15 min).

## Acceptance criteria

- [x] No chromium CI step runs above 70% of its leg-guard line on three consecutive main runs. Proof: `process/cairn/reviews/POLY-256/suite-times.md` (four shards, highest step 4.93 min over 50530773298, 50532165590, 50533554311), layout pinned by `tests/ci/e2e-shards.test.ts`.
- [x] The tests/db local battery has a stated plan when it passes 850 s. Proof: `process/cairn/reviews/POLY-256/db-plan.md`.

## Comments

### @team-lead — 2026-12-19

Feature started. Branch: `feature/poly-256-chromium-shard-headroom`. Light loop under the Principal's grant (2026-12-19): the lead makes the loop's decisions and records them; the merge waits for the Principal's word after an executive summary.

Lead's rulings at the start:
- A third chromium shard, not a rebalance: the two shards use about 13 minutes of step time together, so an even split gives 6.5 each against the 5.6-minute target (70% of the 8.0-minute fail line). If three shards measure above 5.6, go to four. The leg guard's cap and its warn and fail lines stay as they are.
- Criterion 1 says "three consecutive main runs", but ci.yml's e2e legs run on pull requests, not on main pushes. It is read as three consecutive green runs of the new configuration on this PR.
- Criterion 2 is a written plan only: trigger at 850 s locally or 12.0 minutes on any CI db shard; first move a rebalance of infra/ci/db-shards.mjs, then a fourth shard.

### @team-lead — 2026-12-19

PR opened: https://github.com/richmosko/polycarpic/pull/266. Closes when it merges.

Lead's rulings during the loop:
- Four shards, not three: three measured 4.3 / 5.3 / 5.4 min against 5.6, with a minute of run-to-run spread.
- The PR's own runs skipped e2e (the filter had no e2e rule for ci.yml), so the measuring runs are full runs: the PR run on 9e94fc445 after the filter rule landed, then two dispatched by hand.
- The filter rule (five files into the e2e key) is in this loop.
- Run 50533554311 counts as the third run: every e2e leg was green; the run was red in `cairn` from the receiver-test race noted on POLY-187 item 2, fixed here in the test (8d8fd2877) after qa reproduced it with a planted slow child.
