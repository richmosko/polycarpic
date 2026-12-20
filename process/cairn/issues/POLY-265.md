---
id: POLY-265
title: Loop cost attribution
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: implementation-lead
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

## Comments

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-265-loop-cost-attribution`. Tier: Standard; this comment is the plan that stands in for a ruling. Under the Principal's POLY-D grant of 2026-12-20.

Order:
1. The builder measures first and writes `process/cairn/reviews/POLY-265/cause.md`: how a token record gets its issue today (receiver, backfill, `close`, `loop-stats`), and a replay of 2026-12-20's records for POLY-231, POLY-252 and POLY-254 showing what each was credited against what each teammate's records say it spent. No build before that file is pushed.
2. From it the builder proposes the attribution key in the same file. The lead's constraints: a record is credited by something the teammate's session carries (its worktree, its branch or its sub-issue), never by time window alone; the lead's own tokens during overlapping loops are split by a stated rule or reported as shared, not silently given to one loop; old records without the key keep today's behaviour, and the scorecard says which rule produced each figure.
3. qa writes the two-overlapping-loops test red, as one sha, before the build is pushed.
4. Pool size (criterion 3): one CI dispatch measuring 2, 4 and 8 workers in the same run; a same-day control; 10x margins on any time assertion, counts where a count can prove it.
5. Walk app (criterion 4): the option is test-harness only. seceng reads it once it is built.
6. One architect review of one sha.
