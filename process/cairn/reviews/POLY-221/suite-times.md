# POLY-221 C9: CI shard times for tests/db and chromium (qa-221, read 2026-12-19)

Read with `gh run view <id> --json jobs` from the last six green `pull_request` runs of ci.yml, each the run that merged its PR into main (the strict check runs on the branch merged with main). Minutes are completedAt − startedAt. Caps are read from `.github/workflows/ci.yml` and `infra/ci/budgets.json` at ff0785bc7.

**Caps.** db: job `timeout-minutes: 15`; a split is due at 12.0 min (within 20%). e2e: job 15 min, but the Playwright step has `timeout-minutes: 10` and the leg guard (`budgets.json` `e2eLeg`: cap 600 s, warn 0.6, fail 0.8) fails the job when the step passes **8.0 min**, and warns past 6.0 min.

| Run (PR branch) | db 1 job / step | db 2 job / step | db 3 job / step | chromium-1 job / step | chromium-2 job / step |
|---|---|---|---|---|---|
| 50427515146 (poly-196) | 8.8 / 7.9 | 9.1 / 8.3 | 10.1 / 9.3 | 6.3 / 5.4 | 8.1 / **7.3** |
| 50395414841 (poly-204) | 7.6 / 6.8 | 9.9 / 9.2 | 7.3 / 6.6 | 6.5 / 5.7 | 7.6 / 6.8 |
| 50250104676 (poly-253) | 6.5 / 5.9 | 7.8 / 7.1 | 6.8 / 6.0 | 6.6 / 5.9 | 8.2 / **7.4** |
| 50052134857 (poly-202) | 5.7 / 4.8 | 10.0 / 9.1 | 10.9 / 10.0 | 5.4 / 4.8 | 8.1 / **7.4** |
| 50042938328 (poly-244) | 6.2 / 5.3 | 10.4 / 9.6 | 8.7 / 7.9 | 6.1 / 5.3 | 7.8 / 7.0 |
| 50016765753 (poly-190) | 6.2 / 5.5 | 8.0 / 7.1 | 6.8 / 6.1 | 6.4 / 5.7 | 7.1 / 6.4 |

**tests/db.** Highest job 10.9 min (shard 3, poly-202), 73% of the 15-min cap, under the 12.0-min line: no split. Shards are uneven (shard 1 at 4.8–7.9 min, shards 2 and 3 up to 9.6 and 10.0 min of step time), so a rebalance in `infra/ci/db-shards.mjs` would buy more than a fourth shard.

**chromium.** Against the 15-min job cap both shards are far under (8.2 min at most). The binding limit is the leg guard: chromium-2's step ran 6.4–7.4 min, past the 6.0-min warn line in every run and at 92% of the 8.0-min fail line at its highest. chromium-2 is within 20% of the cap that fails the job. No split is made in this loop: ci.yml and the shard count belong to devops-engineer, and the choice is the lead's (a third chromium shard, or a rebalance of 1/2, since chromium-1 runs about 1.6 min shorter).

**Local gate runs (qa-221, the lead's Mac mini, 2026-12-19).** The whole tests/db battery at 9fa7bc302 took 815 s, up from 762 s at POLY-196. That is 91% of the 900 s job cap had it run on one runner, but CI runs it in three shards. Result: 6,149 passed, 5 failed (C7's G5 pre-emption, fixed at 19c2f9ad9, and three pins that follow C1 and C2, fixed in cfd8a6cc8), 1 skipped (S6, by intent). The whole chromium e2e at 9fa7bc302 took 505 s in one run (CI uses two shards): 662 passed, 1 failed (bank-categories.spec.ts:94, the same C7 class, with backend-221).
