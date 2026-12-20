---
id: POLY-252
title: Unit runs clash over the Vite cache
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-252.md, process/cairn/issues/POLY-264.md, apps/web/**, tests/**, scripts/print-pdf.mjs, scripts/export-pdf.sh, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, .github/workflows/**, infra/ci/**, process/cairn/reviews/POLY-252/**]
labels: [testing]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/272
created: 2026-12-17
updated: 2026-12-20
---

From POLY-202. In a run of every unit suite at once, `alt-methods.test.ts` in `@poly/web` failed once with ENOTEMPTY in the Vite cache folder: two runs cleaned the same folder at the same time. Alone it passes (1,386 of 1,386). Seen once, on the Mac, not in CI.

## Acceptance criteria
- [x] Each unit run has its own Vite cache folder, or the clean-up tolerates a second one; ten full parallel runs pass.

## Comments

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-252-test-flakes-vite-and-print-pdf`.

### @devops-engineer — 2026-12-20

Cause: the web unit run's own Vite server (vitest's) and the four test files that start a Vite server (error-page, menu-action, alt-methods, client-address) all used `apps/web/node_modules/.vite`; two runs renamed `deps_*_temp_*` into the same place and one failed with ENOTEMPTY. Fix: `apps/web/vitest.config.ts` gives each run a `cacheDir` of its own in the OS temp folder (removed at exit); each of the four files makes its own (removed in `afterAll`).

Proof. Red before: four web files started at once, 50 rounds on the Mac, 4 rounds failed (ENOTEMPTY on `deps_ssr_temp_*`, and once on `vitest/<hash>/deps___vitest___temp_*`). After: 30 of 30 such rounds pass, and the required proof: 10 rounds of two full `pnpm exec vitest run` in `apps/web` at the same time (`node_modules/.vite` wiped before each round), 20 of 20 runs exit 0, each 1527 of 1527 tests.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/272. Closes when it merges.
