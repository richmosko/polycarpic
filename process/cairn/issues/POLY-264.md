---
id: POLY-264
title: CI: print-pdf cleanup test flakes
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-252.md, process/cairn/issues/POLY-264.md, apps/web/**, tests/**, scripts/print-pdf.mjs, scripts/export-pdf.sh, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, .github/workflows/**, infra/ci/**, process/cairn/reviews/POLY-252/**]
labels: [ci]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/272
created: 2026-12-20
updated: 2026-12-20
---

`test_print_pdf_cleanup` has now failed twice on shared runners, so it is a class. First: run 47799009252, "timeout waiting for DevTools endpoint" (noted on POLY-189, 2026-12-07). Second: CI run 50667133176 (2026-12-20, POLY-262), `test_a_normal_export_leaves_no_profile_dir` found a leftover `/tmp/print-pdf-*` folder. Neither run touched the exporter.

## Acceptance criteria
- [x] The cause of each failure is named (a slow Chrome start, a profile folder removed late, or another test's folder seen by the check).
- [x] The test passes on 20 runs in a row on a CI runner, or the fault in the exporter's cleanup is fixed and shown red before the fix.

## Comments

### @team-lead — 2026-12-20

Runs inside POLY-252's loop. Branch: `feature/poly-252-test-flakes-vite-and-print-pdf`.

### @devops-engineer — 2026-12-20

Causes are in `process/cairn/reviews/POLY-252/print-pdf-cause.md`: run 47799009252 was a slow Chrome start against the then 20 s endpoint wait (fixed earlier by `88a70d8aa`); run 50667133176 was the profile written again after the delete by a Chrome helper process that outlived the main one (inferred from the code path; the log does not list the folder).

Fix in `scripts/print-pdf.mjs` (Chrome in its own process group, the group stopped before the delete, 10 delete retries). Red before the fix: `test_a_helper_that_outlives_chrome_cannot_recreate_the_profile` fails on the old exporter (real Chrome, Mac) and passes after it. 20 runs in a row on a CI runner: dispatch run 50679701287 ran the whole `test_print_pdf_cleanup` file (7 tests) 20 times in one step of the `cairn` job under 6 busy loops, 20 of 20 passed; the step was removed again before the PR.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/272. Closes when it merges.
