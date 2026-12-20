---
id: POLY-265
title: Loop cost attribution
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: [tooling, cairn]
priority: P2
pr: null
created: 2026-12-20
updated: 2026-12-20
---

With loops side by side, token costs land on the wrong loop: on 2026-12-20 POLY-231 closed at $1.15 with `cost=None` on two sub-issues while POLY-254's window read $29 and listed POLY-231's and POLY-252's teammates. Rows 45, 14 (pool part) and 35 of `process/cairn/reviews/POLY-187/inventory.md`.

## Acceptance criteria
- [ ] The fault is reproduced and measured: two loops at once, tokens credited to each against what each spent.
- [ ] `cairn close` and `cairn loop-stats` attribute a teammate's tokens to its own loop (by branch or worktree, not by time window alone); a test with two overlapping loops pins it.
- [ ] The receiver's lookup pool is measured in CI at 2, 4 and 8 workers and the smallest that holds the cold-flush time is kept; the self-stop margin test follows the measured figure.
- [ ] Walk app: a tracked option writes the MFA secret line in `apps/web/tests/e2e/serve.ts`; seceng confirms CI and deploy cannot set it.

Tier: Standard, architect as reviewer; seceng reads the walk-app option.