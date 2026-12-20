---
id: POLY-252
title: Unit runs clash over the Vite cache
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: [testing]
priority: P3
pr: null
created: 2026-12-17
updated: 2026-12-20
---

From POLY-202. In a run of every unit suite at once, `alt-methods.test.ts` in `@poly/web` failed once with ENOTEMPTY in the Vite cache folder: two runs cleaned the same folder at the same time. Alone it passes (1,386 of 1,386). Seen once, on the Mac, not in CI.

## Acceptance criteria
- [ ] Each unit run has its own Vite cache folder, or the clean-up tolerates a second one; ten full parallel runs pass.
