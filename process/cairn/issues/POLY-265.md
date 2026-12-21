---
id: POLY-265
title: Loop cost attribution
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: implementation-lead
labels: [tooling, cairn]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/276
created: 2026-12-20
updated: 2026-12-20
---

With loops side by side, token costs land on the wrong loop: on 2026-12-20 POLY-231 closed at $1.15 with `cost=None` on two sub-issues while POLY-254's window read $29 and listed POLY-231's and POLY-252's teammates. Rows 45, 14 (pool part) and 35 of `process/cairn/reviews/POLY-187/inventory.md`.

## Acceptance criteria
- [x] The fault is reproduced and measured: two loops at once, tokens credited to each against what each spent.
- [x] `cairn close` and `cairn loop-stats` attribute a teammate's tokens to its own loop (by branch or worktree, not by time window alone); a test with two overlapping loops pins it.
- [x] The receiver's lookup pool is measured in CI at 2, 4 and 8 workers and the smallest that holds the cold-flush time is kept; the self-stop margin test follows the measured figure.
- [x] Walk app: a tracked option writes the MFA secret line in `apps/web/tests/e2e/serve.ts`; seceng confirms CI and deploy cannot set it.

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

### @qa-engineer — 2026-12-20

Validate verdict on 8ed8b9c95 (build) plus the test commit beside this comment: **pass, all four criteria ticked.**

| criterion | proving test / record | result |
|---|---|---|
| 1 reproduced and measured | `reviews/POLY-265/cause.md` (b), the 2026-12-20 replay (POLY-231 credited 3.5M of 63.4M spent); `test_loopkey.py::ReceiverLoopsOnSeparateBranchesTests` red on 8c48a00b4 for the loop the checkout is not on | met |
| 2 own-loop attribution, two overlapping loops | `test_loopkey.py`: `ReceiverTwoOverlappingLoopsTests`, `ReceiverLoopsOnSeparateBranchesTests` (+ remote-only), `MergedIntoWhichMainTests`, `TwoOverlappingLoopsReaderTests` (`close`'s `token_actuals` by role), `TwoOverlappingLoopsScorecardTests` (`loop-stats` rules + lead-shared lines), `LeadSharedBucketKindTests` | test_loopkey.py 41 green |
| 3 pool at 2/4/8, margin test | `cairnlib/attribution.py` comment: one CI run, 5.25 / 4.48 / 4.44 s, 4 kept; `test_otel_receiver_self_stop.py` margin turned into an order check (architect F3-pool) | 37 green |
| 4 walk-app option | `tests/layers/poly-265-walk-flag.test.ts` (git ls-files scan, prose exempt by extension only); seceng read `security-read.md` @ bed54b88c, F1-F4 closed | 3 green |

Red first: the two-overlapping-loops tests at 04d5e5629 (20 of 23 red before the build); F1 at 842c71691, R1 at ce28b73ed, each red on the build it followed.

Planted faults, one guard reverted at a time, each red on its own tests: tree id-shape guard; suffix bound `\d+` (also crashes the receiver setup on a 5,000-digit name); branch bound `\d+`; `loops` written as a string (privacy value pin); `main` ancestor check removed; `origin/main` ancestor check removed; walk flag added to `infra/ci/anchor.mjs`; a `process.env` read in `serve.ts`; the old folder-wide prose exemption.

Also green as run: `test_otel_receiver.py` 31, `test_estimation.py` 81, `test_loop_stats.py` 55, `test_tokens_endpoint.py` 31, `test_dashboard_token_block.py` 19. Container suites and the full suite are not run here (lead's gate).

Open, not blocking: no separate same-day control run for the pool (the 8-worker arm, the old default, ran in the same job in rotated order); the walk-flag test was written by the builder, so it had no red first (planted afterwards, above).

Order-check plant, on 8ed8b9c95 (`test_otel_receiver_self_stop.py`). Plant B wrote the self-stop line when the drain was seen, before the in-window event: both order checks went red (`_log_lines == []`, in LastSessionSelfStopTests and GraceWindowFlushContentTests). Plant A ignored grace, so the receiver stopped one or two 0.2 s ticks after the drain: both order tests stayed green and `test_a_start_during_the_grace_window_cancels_the_exit` went red. The grace length is pinned by that test, not by the order checks (the old margin check would also have stayed green under A). No test change.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/276. Closes when it merges.
