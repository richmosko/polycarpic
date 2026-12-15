---
id: POLY-230
title: Receiver: cache milestone windows
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-230.md, scripts/cairn/**, tests/workflow/**, .github/workflows/**, process/TRACKER.md, process/cairn/reviews/POLY-230/**]
labels: [tooling, cairn]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/236
created: 2026-12-15
updated: 2026-12-15
---

The otel receiver's flush calls cairn.milestone_windows (scripts/cairn/cairnlib/attribution.py:46), which runs about two `git log --follow` subprocesses per milestone file: 52 subprocesses and 4.75 s per flush with 24 milestone files (the docstring says 0.23 s for 14). It grew with the milestone re-cut of 2026-12-15. The shutdown flush then raced the tests' 5 s wait and the required `cairn` job failed on 3 of 6 commits of POLY-223; POLY-223 raised the waits to 30 s (b9aefe7d) as the smallest fix.

Tier: Light (a CI and tooling follow-up with no change in behaviour on a guarded path). Roster: devops-engineer; the builder changes the tests with the code; the lead reads the diff; CI is the check.

## Acceptance criteria
- [x] milestone_windows is cached until a milestone file changes, and a flush with 24 milestone files takes under 0.5 s, measured in a test. (`test_milestone_windows_cache.py`: `test_second_call_with_24_files_spawns_nothing_and_is_fast`, warm 1 ms against the 0.5 s bound; real repo cold 4.8 s -> 1.1 s, warm 7 ms)
- [x] The receiver exits within 5 s of SIGTERM with 50 milestone files; the tests' shutdown wait returns to a figure with stated headroom. (`test_receiver_exits_within_5s_of_sigterm_with_50_milestone_files`: 0.14 s with a 0.1 s git shim, parent 6.4 s; wait back to 30 s, about 27x the 1.1 s cold flush; the row with no prior flush has an 8 s bound by the lead's decision, the 5 s of this criterion is held by the prior-flush row at 33x)
- [x] The docstring's figure matches the measurement. (`milestone_windows` docstring: 4.8 s serial, 1.1 s cold, about 7 ms warm)

## Comments

### @team-lead — 2026-12-15

Feature started. Branch: `feature/poly-230-receiver-cache-windows`. Tier: Light. Runs beside the other POLY-D loop of 2026-12-15; the two touch disjoint files.

### @team-lead — 2026-12-15

PR opened: https://github.com/richmosko/polycarpic/pull/236. Light tier: CI is the check; the merge waits for the Principal.

### @team-lead — 2026-12-15

CI green on the PR's own run (49514805565, re-run of one job; the builder's measurements cleared this change of the self-stop margin failure). Merging via PR #236 on the Principal's word. Closing.
