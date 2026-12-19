# POLY-256b plants: tests/ci/e2e-shards.test.ts (qa-engineer, 2026-12-19)

The rule is one function, `shardViolations(workflow)`, run on the real `ci.yml` and on mutated copies. Each plant is a
standing test in the file, so it is re-proved on every run. Plants mutate a three-shard copy of the real workflow, so
they hold before and after the build. Run: `pnpm exec vitest run -c tests/ci/vitest.config.ts tests/ci/e2e-shards.test.ts`.

| Plant | Violation the rule reports |
|---|---|
| Real ci.yml before the build (two shards, 6a041525d) | `N=2 is under the 3-shard floor`, the only violation: the red the build must turn green |
| Two shards | under the 3-shard floor |
| A leg removed (chromium-2 of 3) | `shard 2/3 is missing`, `N=3 but 2 chromium legs` |
| A shard index repeated (2/3 twice, 3/3 gone) | `shard 2/3 appears 2 times`, `shard 3/3 is missing` |
| Totals disagree (3/4 beside 1/3, 2/3) | `shard totals disagree` |
| A leg named for the wrong shard | `must be chromium-3`, `leg names repeat` |
| A chromium leg with no `--shard` | `not exactly --project=chromium --shard=k/N` |
| rate-limit leg dropped | `rate-limit leg is not present exactly once` |
| An artifact name loses `${{ matrix.leg }}` | `not named per leg` |
| `app` stops needing `e2e` | `app does not need e2e` |
| The e2e step skipped on one leg (`if: matrix.leg != ...`) | `conditional on the matrix` |

Positive cases: the three-shard copy and a four-shard copy both pass with no edit to the test.

`tests/ci/ci-e2e.test.ts` pinned the leg names as exactly `chromium-1, chromium-2, rate-limit`; it now pins the shape
`chromium-1..N, rate-limit`, so a shard count change needs no edit there either.
