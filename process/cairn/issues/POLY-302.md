---
id: POLY-302
title: Receiver self-stop test: wider margin
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/327
created: 2026-12-28
updated: 2027-01-01
---


`test_otel_receiver_self_stop` allows a one-second grace and went red once on a shared CI runner on PR #302 (run 52261578500), green on a rerun. Shared runners have run 17 times slower than this Mac.

## Acceptance criteria

- [x] The test's timing margin is at least ten times what the run needs on this Mac, or the test proves the stop by a count and not by a clock. — scripts/cairn/tests/test_otel_receiver_self_stop.py: test_a_start_during_the_grace_window_cancels_the_exit (a 10 s grace for about 0.25 s of work); `process/cairn/reviews/POLY-302/race.md`
- [x] A planted fault that removes the self-stop still turns the test red. — scripts/cairn/tests/test_otel_receiver_self_stop.py: test_one_session_start_end_exits_after_grace_period_with_a_flush; `process/cairn/reviews/POLY-302/plants-output.txt`

## Comments

### @team-lead — 2027-01-01

Plan.

Premise checked: `test_a_start_during_the_grace_window_cancels_the_exit` in `scripts/cairn/tests/test_otel_receiver_self_stop.py` sets `grace = 1.0`. Between the session's end and the second registration it sleeps 0.1 s and starts one child process; the file's own comment measures such a child at 0.15 s here and 1.4 to 2.6 s on a shared runner. On a slow run the registration lands after the grace and the receiver has stopped. The CI log of run 52261578500 is no longer kept, so which test went red there is not shown; this is the only test in the file with a one-second grace for work that must land inside it.

Criteria and proof:
1. Margin: `grace = INSIDE_WINDOW_GRACE` (10 s, the constant the file's two other in-window tests use): 40 times the 0.25 s the step needs here. The race is reproduced first with a planted 1.5 s delay in place of the 0.1 s sleep: red on the old grace, green on the new, three runs each.
2. A fault still turns the file red: one plant that never self-stops (`test_one_session_start_end_exits_after_grace_period_with_a_flush`), one that does not cancel on a new session (this test).

Files: the one test file; the review folder. `otel_receiver.py` is not changed.
Expected risk: high (box: a cairn test).
Cost in wall time: the test waits out the grace, so the file takes about 10 s longer (35 s measured today, alone).
Estimate: 30 minutes, about $6.

### @team-lead — 2027-01-01

PR opened: https://github.com/richmosko/polycarpic/pull/327. Closes when it merges. Review: three reads, no blocking finding, nothing open at 739792388581.
