---
id: POLY-252
title: Unit runs clash over the Vite cache
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-252.md, process/cairn/issues/POLY-264.md, apps/web/**, tests/**, scripts/print-pdf.mjs, scripts/export-pdf.sh, package.json, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, .github/workflows/**, infra/ci/**, process/cairn/reviews/POLY-252/**]
labels: [testing]
priority: P3
pr: null
created: 2026-12-17
updated: 2026-12-20
---

From POLY-202. In a run of every unit suite at once, `alt-methods.test.ts` in `@poly/web` failed once with ENOTEMPTY in the Vite cache folder: two runs cleaned the same folder at the same time. Alone it passes (1,386 of 1,386). Seen once, on the Mac, not in CI.

## Acceptance criteria
- [ ] Each unit run has its own Vite cache folder, or the clean-up tolerates a second one; ten full parallel runs pass.

## Comments

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-252-test-flakes-vite-and-print-pdf`.
