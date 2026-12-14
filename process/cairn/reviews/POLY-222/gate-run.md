# POLY-222 — Validate gate run (qa-engineer)

PR #228, CI run 49413043638 (`pull_request`), head `e5a8ad00`; verified code `954e7bb0` (`cairn gate --head 954e7bb0`: PASS, team-lead).
Conclusion: **success**, every job. Run wall time 13 min 44 s (22:50:47Z to 23:04:31Z).

| Job | Result | Time | Cap | Share of cap |
|---|---|---|---|---|
| guard | success | 0:25 | 5 min | 8% |
| cairn | success | 0:28 | 20 min | 2% |
| changes | success | 0:21 | 5 min | 7% |
| unit | success | 1:40 | 15 min | 11% |
| lint | success | 7:26 | 10 min | 74% |
| db (1) | success | 6:16 | 15 min | 42% |
| db (2) | success | 8:53 | 15 min | 59% |
| db (3) | success | 5:07 | 15 min | 34% |
| e2e (chromium-1) | success | 4:30 | 15 min | 30% |
| e2e (chromium-2) | success | 5:06 | 15 min | 34% |
| e2e (rate-limit) | success | 2:25 | 15 min | 16% |
| image | success | 7:34 | 20 min | 38% |
| backup | success | 11:18 | 20 min | 57% |
| provision | success | 6:21 | 15 min | 42% |
| deploy-real | success | 12:55 | 15 min | **86%: within 20% of its cap** |
| app | success | 0:08 | 5 min | 3% |

Local, on `954e7bb0` (qa, before the PR): whole e2e 441/441 in 6.0 min; web unit 1051/1051; tests/layers 1305/1305. The three tests red at `a9c99a55` (decision 7, Suspense default) are green.

Watch: deploy-real at 86% of its 15-minute cap; lint at 74% of 10 minutes. Neither is this loop's change (page-only build).
