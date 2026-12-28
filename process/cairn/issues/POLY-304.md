---
id: POLY-304
title: Viewer trail checks and dead wording
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---

Follow-ups from the POLY-198 reviews; none blocks it.

- `apps/web/src/lib/transactions/UngroupDialog.svelte:71` and `CorrectImportDialog.svelte:60`: `who` still ends in `: 'a manager'`. The branch cannot be reached now that a poster has two kinds.
- `apps/web/tests/e2e/ungroup.spec.ts` (viewer test): the name is checked in the page data only, where the members list also puts it. Check it in the popover.
- `combine.spec.ts` and `correct-imported.spec.ts`: the pattern `(?!a manager)` also passes on "a former member".
- The entities spec's address check is a pattern on three handles.

## Acceptance criteria

- [ ] The two dead branches are removed.
- [ ] Each viewer trail test asserts the poster's name on screen, taken from the fixture.

