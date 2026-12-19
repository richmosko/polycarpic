# POLY-256 plan: tests/db battery growth (devops-engineer, 2026-12-19)

Trend: 727 s (POLY-204), 762 s (POLY-196), 815 s (POLY-221) locally against a 900 s cap. CI runs three shards (`infra/ci/db-shards.mjs`), job cap 15 min; highest job 10.9 min, step 10.0 min (qa-221, suite-times.md).

**Trigger** (either one): the local whole battery passes 850 s, or any CI db shard step passes 12.0 min.

**Move 1, rebalance.** Shards are uneven (shard 1 at 4.8-7.9 min of step, shards 2 and 3 up to 9.6 and 10.0). Re-weight `db-shards.mjs` from the last timing artifacts (`ci-test-runs-db-*`) so the three steps land within 10% of each other. No new runner; the CI total stays the same and the highest shard drops by about 1.5 min.

**Move 2, fourth shard** only if after Move 1 the highest shard is still above 12.0 min or the local battery is above 850 s with a balanced split: raise SHARD_COUNT to 4 and extend the matrix in ci.yml, the pins in tests/ci/db-shards.test.ts and ci-workflow.test.ts, and the INFRA leg text, in one commit.

**Measure after each move**: three consecutive green PR runs, each shard step read from the job steps; qa confirms every test runs exactly once across shards.

No db shard change in POLY-256.
