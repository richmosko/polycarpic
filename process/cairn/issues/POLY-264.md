---
id: POLY-264
title: CI: print-pdf cleanup test flakes
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-252.md, process/cairn/issues/POLY-264.md, apps/web/**, tests/**, scripts/print-pdf.mjs, scripts/export-pdf.sh, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, .github/workflows/**, infra/ci/**, process/cairn/reviews/POLY-252/**]
labels: [ci]
priority: P3
pr: null
created: 2026-12-20
updated: 2026-12-20
---

`test_print_pdf_cleanup` has now failed twice on shared runners, so it is a class. First: run 47799009252, "timeout waiting for DevTools endpoint" (noted on POLY-189, 2026-12-07). Second: CI run 50667133176 (2026-12-20, POLY-262), `test_a_normal_export_leaves_no_profile_dir` found a leftover `/tmp/print-pdf-*` folder. Neither run touched the exporter.

## Acceptance criteria
- [ ] The cause of each failure is named (a slow Chrome start, a profile folder removed late, or another test's folder seen by the check).
- [ ] The test passes on 20 runs in a row on a CI runner, or the fault in the exporter's cleanup is fixed and shown red before the fix.

## Comments

### @team-lead — 2026-12-20

Runs inside POLY-252's loop. Branch: `feature/poly-252-test-flakes-vite-and-print-pdf`.
