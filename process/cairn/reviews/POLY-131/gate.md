# POLY-131 gate (qa-engineer, POLY-131c), on bd1a80c9

Verdict: green. Every count below was reproduced by qa, not taken from the builder.

| Check | Command (from the repo root) | Result | Time |
|---|---|---|---|
| tests/layers and packages/db/src, clean checkout (git archive of bd1a80c9, frozen install, no node_modules from the tree) | `pnpm exec vitest run tests/layers packages/db/src` | 21 files, 1416 of 1416 passed | 25 s |
| Whole tests/db folder, after `svelte-kit sync` and `pnpm --filter @poly/web build` | `pnpm exec vitest run -c tests/db/vitest.config.ts` | 78 of 78 files, 2322 passed, 1 skipped | 319 s |
| eslint over packages, apps, scripts/layers, tests/ci, tests/db | `pnpm exec eslint packages apps scripts/layers tests/ci tests/db` | no problems | |
| migration file check | `pnpm --filter @poly/db check-migrations` | passes | |
| containers left running | `docker ps` | none | |

The one skip is `tests/db/web-server-limits.test.ts` S6, an opt-in measurement (`POLY_MEASURE_S6=1`), not a POLY-131 test.
Suite-time note: the whole db folder took 319 s on a quiet machine (builder reported 289 s); the layers plus db-unit run is 25 s, and the new
test files (sql-lexer, poly-131-lint, n3-surface, rollback-failure, pool-seatbelts) are all no-container.

## Every red in red-run.md is green

All reds listed there (lexer table and long-tag rows, S4, W1 to W3, HTML sinks including F4, F7, F10, N3 surface and caller scan, N3-5,
L-2 at both sites with the per-wrapper labels, B4 for app, worker and auth, the unknown pool name, the tsc probe's three real refusals)
pass in the clean-checkout run above. The mutant results recorded there were run on the builds of their day; the build has since
changed (F1, F2, F4, B1 to B5, F7, F10), so the mutants are not re-run here; the tests they proved are unchanged except where the
text above says so.

## Ruled items in the tree (grep)

- Lint lexer `scripts/layers/sql-text.mjs`; file-check copy exports `stripComments` in `packages/db/src/migrations-check.ts`; both end a line comment at CR or LF and no
  4096 window remains in either; check name `standard-conforming-strings` exists.
- `poly/no-html-sink` in `plugin.mjs`, enabled in the layers block and the svelte block of `generate.mjs`.
- `configure`, `close` and `PoolConfig` are exported by `db/startup` and by no other db entry; `AppPoolRefused` and `WorkerPoolRefused` exist in `pool.ts`.
- `rollbackFailed` is called from `context.ts` and `startup.ts`; `GLOBALS = Object` has its space; `git ls-files spikes prototype` is empty.
- Docs: ARCH d329bebe (the lint, the lexer, db/startup, the failed ROLLBACK), SECURITY 39e7d1bd (C-41, the session-SET rule) say what the tree does; neither carries history.

## Changed existing pins, as-was against as-now

- The nine `24-svelte-html` fixtures: only the `@expect` line changed (`no-restricted-syntax` to `poly/no-html-sink`); each body is untouched and still fails on the new rule.
- `migrations-check.test.ts`: nine inputs moved to `packages/db/fixtures/refused/*.sql`, character for character; the assertions got stricter (exact problem and detail, fixture non-empty).
- `tests/db/wrappers.test.ts`: `close` is asserted absent from db/operator. `tests/db/checks.test.ts:91`: `'poly_app'` to `'app'` (reviewed in red-run.md).

## Not covered

- The pg backend id is not shown to be absent from the pool after a failed ROLLBACK: the tests assert `release(err)` with the raw error (pg-pool destroys on a truthy argument); a pid-level test needs a purpose-built container case.
- F3 and F8 are recorded as stated limits and a follow-up (lead), no test.
