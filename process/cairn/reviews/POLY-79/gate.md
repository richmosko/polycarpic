# POLY-79 gate (qa-79)

Tree: `dcbf7a8f` on `feature/poly-79-tracker-worktree-tooling`. Machine quiet before the run: `ps` showed no
test, runner, server or container-suite process (Docker Desktop idle, Claude and Chrome app helpers only);
every other teammate idle, lead's servers stopped.

| # | Command (CI's, cairn job unless noted) | Result |
|---|---|---|
| 1 | `scripts/cairn/cairn check` | ok; one warning: POLY-143.md is 24.0 KB, at the 24 KB cap |
| 2 | `python3 scripts/cairn/run_tests.py --gate green` (both roots: scripts/cairn/tests and tests/workflow) | **2233 ran, OK, skipped=4**, 131 files, 8 workers, **136.4 s run / 2:16.5 wall**, 387% cpu |
| 3 | `node --test $(find scripts/cairn/tests/js -name '*.test.js' ! -name token-chart-logic.test.js)` | 447 pass, 0 fail, 0 skipped |
| 4 | guard: `node infra/ci/check-experiments.mjs` | exit 0 |
| 5 | guard: `node infra/ci/check-bidi.mjs` | exit 0 |
| 6 | guard: gitleaks 8.30.1 (CI's pinned version) `git --redact --no-banner --log-opts origin/main..HEAD .` | 99 commits scanned, no leaks |

Skips in 2 (3 named lines in the log; the fourth is not printed as a SKIP line by the runner):
- `test_base_theme_contrast_gate`: no cross-dimension co-occurring pairs found yet (data-dependent, as on CI).
- `test_js_suite_node_modules_independence`: layerchart is present in this checkout, so the absent case cannot run.
- `test_prices_table` real-token-usage test: no committed process/cairn/metrics/token-usage.jsonl in the worktree.

Not run, and why:
- guard `check-pins.mjs .github infra/ci` and `check-run-expr.mjs .github`: the worktree guard refuses any command whose
  arguments name `.github` ("names git in a form too complex"), in three spellings. I did not script around it. The loop changes
  no workflow file and no infra/ci file. **Not run locally.** Evidence instead: CI run 47042341681, job `guard`, at
  `dcbf7a8f`, ran both and passed (per the lead; the same run's `cairn` job passed too). The lead does not run a command
  on my behalf that the guard refused to me.
- lint job (pnpm install, eslint, layers, types, audit, tests/ci, infra lint, actionlint): no `node_modules` in the worktree and
  actionlint is not installed; the loop changes nothing under tests/ci, infra/, package.json or the workflow (diff against main empty).
- `check_dist_freshness.py --ci`: exit 2, "cannot-run" (drizzle-kit and zod missing without pnpm install); generator sources untouched by this loop.
- Container suites (tests/db, tests/infra, tests/image, tests/log, tests/config): none of this loop's files feed them.

Red: none.
