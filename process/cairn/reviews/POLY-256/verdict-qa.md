# POLY-256 qa verdict (qa-engineer, 2026-12-19)

**Pass**, both criteria.

| Criterion | Result | Proof |
|---|---|---|
| 1. No chromium step above 70% of its leg-guard line (5.6 of 8.0 min) on three consecutive runs (lead: green runs of the new layout on this PR) | Four shards, highest step 4.93 min (88% of target, 62% of the fail line) over 50530773298, 50532165590, 50533554311 | `suite-times.md`; layout pinned by `tests/ci/e2e-shards.test.ts` |
| 2. tests/db battery has a stated plan at 850 s | Written: trigger 850 s local or 12.0 min on any CI db shard; rebalance first, fourth shard second | `db-plan.md` (devops-engineer) |

**Coverage.** Each four-shard run ran 663 chromium tests: 190 + 153 + 158 + 162. Every test ran once, and the set of
test names equals the last green two-shard run (50453062113, 343 + 320). No spec changed.

**Tests.** `tests/ci/e2e-shards.test.ts` failed on the two-shard ci.yml (N=2 under the 3-shard floor) and passes on four
with no edit. It stands red on ten planted layouts. devops's filter rule (ci.yml and the leg files in the `e2e` key) is
red on each of three planted removals. See `plants.md`.

**Also fixed.** A race in the `cairn` job's receiver test, `test_otel_receiver_hardening.py` (8d8fd2877, test only).
It was red twice on 50533554311. Reproduced 3 of 3 on a planted slow child, green 3 of 3 after the fix, and the file
passes 26 of 26.

**Change on the way.** Three shards were measured first: 50529239314, steps 4.33 / 5.28 / 5.42. That left 97% of the
target on chromium-3, too thin, so the lead ruled four.
