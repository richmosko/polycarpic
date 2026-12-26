# Suites by path

Run from the repository root unless a row says otherwise. Checked against the tree on 2026-12-25; a row marked CI-only cannot run on this Mac.

| Paths | Local command | CI job |
|---|---|---|
| `packages/*/src/**/*.test.ts`, `apps/*/src` | `pnpm --filter @poly/<pkg> test` | unit |
| `apps/web/src/**/*.test.ts`, `apps/web/tests/unit` | `pnpm --filter @poly/web test` | unit |
| `tests/config`, `tests/image`, `tests/log` | `pnpm exec vitest run -c tests/config/vitest.config.ts` | unit |
| `tests/ci` | `pnpm exec vitest run -c tests/ci/vitest.config.ts [file]` | lint |
| `tests/layers` | `pnpm exec vitest run tests/layers --exclude '.claude/**'` | lint |
| `tests/infra/*.test.ts` | `pnpm exec vitest run -c tests/infra/vitest.config.ts` | lint |
| `tests/db/*.test.ts`, `tests/db/pgtap/*.sql` | `pnpm exec vitest run -c tests/db/vitest.config.ts tests/db/<file>.test.ts` (starts a container; build web first with `pnpm --filter @poly/web build`) | db |
| `apps/web/tests/e2e/*.spec.ts` | from `apps/web`: `pnpm run e2e --project=chromium -g "<title>" <files>` (starts a container, binds 4173) | e2e |
| `tests/infra/ops`, `tests/infra/operator` (Python) | `PYTHONPATH=scripts/cairn/ci_hooks python3 -m unittest discover -s tests/infra/ops -t tests/infra/ops -p <file>` | provision |
| `scripts/cairn/tests/test_*.py`, `tests/workflow/test_*.py` | from `scripts/cairn/`: `python3 run_tests.py -p "test_<area>*.py"` | cairn |
| `scripts/cairn/tests/js` | `node --test "scripts/cairn/tests/js/**/*.test.js"` | cairn |
| lint, cairn and guard jobs together | `pnpm pre-pr` (committed head only) | lint, cairn, guard |

CI-only on this Mac:

| Paths | CI job | Why |
|---|---|---|
| `tests/infra/image` | image | needs the built image |
| `tests/infra/backup` | backup | compose bind mounts |
| `tests/infra/provision/*.test.ts` | provision | Colima shares only `/tmp/colima`, so the repository is empty inside the container |
| `tests/infra/deploy-real` | deploy-real | sudo on a real box |

- In the `provision` job the Python step runs before the container tests. A red Python test skips them.
- A full CI run on a branch: `gh workflow run ci.yml --ref <branch>`. A push to an open PR restarts that PR's checks; a second dispatch on one ref cancels the first.
- `pnpm pre-pr` fails two steps on this Mac for machine reasons (the Compose pin and actionlint's shellcheck). Read which step failed.
- Only one container suite runs at a time on this machine.
