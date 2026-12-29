---
id: POLY-304
title: Viewer trail checks and dead wording
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/307
created: 2026-12-28
updated: 2026-12-28
---

Follow-ups from the POLY-198 reviews; none blocks it.

- `apps/web/src/lib/transactions/UngroupDialog.svelte:71` and `CorrectImportDialog.svelte:60`: `who` still ends in `: 'a manager'`. The branch cannot be reached now that a poster has two kinds.
- `apps/web/tests/e2e/ungroup.spec.ts` (viewer test): the name is checked in the page data only, where the members list also puts it. Check it in the popover.
- `combine.spec.ts` and `correct-imported.spec.ts`: the pattern `(?!a manager)` also passes on "a former member".
- The entities spec's address check is a pattern on three handles.

## Acceptance criteria

- [x] The two dead branches are removed. — apps/web/src/lib/transactions/UngroupDialog.svelte:71 and CorrectImportDialog.svelte:60; `pnpm -r typecheck` clean
- [x] Each viewer trail test asserts the poster's name on screen, taken from the fixture. — apps/web/tests/e2e/combine.spec.ts: "#viewer and #viewer-combine-popover"; ungroup.spec.ts: "SC7, POLY-198"; correct-imported.spec.ts: "§8.7, POLY-198"

## Comments

### @team-lead — 2026-12-28

Plan (work-issue, one session). Forecast risk: reviewed.
- Criterion 1, dead branches: `who` in UngroupDialog.svelte and CorrectImportDialog.svelte loses its unreachable third arm. No test can reach it; the type has two kinds, so typecheck is the proof.
- Criterion 2, each viewer trail test asserts the poster's name on screen from the fixture: `REVIEW_NAMES` exported from review-fixtures.ts; combine, correct-imported and ungroup specs assert "<verb> by Rhea Owner on" in the popover. Each shown red by a planted fault.
- Also from the body: the entities address check reads every other seeded address from the database in place of a pattern on three handles.
- The tests are tightened, not new behaviour, so there is no red commit first; the planted faults stand in for it.
- No design doc changes. Estimate: 60 minutes, $25.
- Frontend skill: POLY-282's skill is its own issue after this one (a skill file is high risk under the gate surface); gaps met here are noted below for it.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/307. Closes when it merges.
