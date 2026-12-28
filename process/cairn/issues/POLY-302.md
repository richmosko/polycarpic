---
id: POLY-302
title: Receiver self-stop test: wider margin
status: backlog
milestone: POLY-S
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---


`test_otel_receiver_self_stop` allows a one-second grace and went red once on a shared CI runner on PR #302 (run 52261578500), green on a rerun. Shared runners have run 17 times slower than this Mac.

## Acceptance criteria

- [ ] The test's timing margin is at least ten times what the run needs on this Mac, or the test proves the stop by a count and not by a clock.
- [ ] A planted fault that removes the self-stop still turns the test red.
