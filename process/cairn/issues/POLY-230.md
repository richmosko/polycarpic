---
id: POLY-230
title: Receiver: cache milestone windows
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-230.md, scripts/cairn/**, tests/workflow/**, .github/workflows/**, process/TRACKER.md, process/cairn/reviews/POLY-230/**]
labels: [tooling, cairn]
priority: P1
pr: null
created: 2026-12-15
updated: 2026-12-15
---

The otel receiver's flush calls cairn.milestone_windows (scripts/cairn/cairnlib/attribution.py:46), which runs about two `git log --follow` subprocesses per milestone file: 52 subprocesses and 4.75 s per flush with 24 milestone files (the docstring says 0.23 s for 14). It grew with the milestone re-cut of 2026-12-15. The shutdown flush then raced the tests' 5 s wait and the required `cairn` job failed on 3 of 6 commits of POLY-223; POLY-223 raised the waits to 30 s (b9aefe7d) as the smallest fix.

Tier: Light (a CI and tooling follow-up with no change in behaviour on a guarded path). Roster: devops-engineer; the builder changes the tests with the code; the lead reads the diff; CI is the check.

## Acceptance criteria
- [ ] milestone_windows is computed once per receiver run (or cached until a milestone file changes), and a flush with 24 milestone files takes under 0.5 s, measured in a test.
- [ ] The receiver exits within 5 s of SIGTERM with 50 milestone files; the tests' shutdown wait returns to a figure with stated headroom.
- [ ] The docstring's figure matches the measurement.

## Comments

### @team-lead — 2026-12-15

Feature started. Branch: `feature/poly-230-receiver-cache-windows`. Tier: Light. Runs beside the other POLY-D loop of 2026-12-15; the two touch disjoint files.
