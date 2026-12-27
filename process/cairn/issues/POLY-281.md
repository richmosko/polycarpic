---
id: POLY-281
title: Tracker and hooks for single-session loops
status: done
milestone: POLY-S
parent: null
blocked_by: [POLY-280, POLY-292, POLY-293]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/296
created: 2026-12-25
updated: 2026-12-26
---

cairn's guards assume teammates. Change or retire them for a loop with one writer.

**Effort:** L.

## Acceptance criteria
- [x] Push-time path checks, sub-issue requirements and the worktree identity hook work, or are retired by name, for a single-session loop. — scripts/cairn/tests/test_poly281_single_session_guards.py: OneWriter (five tests, through the real push and commit shims); tests/workflow/test_poly224_worktree_identity_hook.py: test_lead_has_no_agent_type, test_cwd_is_the_main_checkout. Nothing is retired here; `.claude/skills/work-issue/references/guards.md` names each guard
- [x] `cairn loop-stats` and cost attribution report a single-session loop correctly. — scripts/cairn/tests/test_poly281_single_session_cost.py: SessionTitleIsNotATeammateName, ANameOutsideTheRoster, ADoneIssueOnAnUnmergedBranchIsStillALoop, TheFlushAfterABranchChange, TheLiveReceiverAcrossAMerge, TheLiveReceiverOnMainInsideAMilestone, TheScorecardOfAMergedIssue, LoopStatsAsksForAFlushFirst. Not counted: tool calls of in-process subagents
- [x] `/start-feature`, `/finish-feature` and `/merge-pr` are folded into `work-issue` or reduced to what it calls. — folded: tests/workflow/test_poly281_work_issue_closing.py: MetricsSync, SkillText. The three skills themselves are deleted with the roster in POLY-283
- [x] Any settings change is handed to the Principal as one command. — no settings change was needed

## Comments

### @team-lead — 2026-12-25

From the POLY-277 reviews: (1) a check that refuses a merge unless risk.py ran with --expect-head on the pull request's head and review.md names a reviewed sha; today both are prose in work-issue step 6. (2) process/STATE.md is low and is printed into every session at start; decide whether its closing edit should be read.

### @team-lead — 2026-12-26

Plan (`/work-issue`). Premise checked by a read of every guard (inventory in the session; findings below). The roster stays usable until POLY-283, so nothing here breaks a roster loop.

Findings:
- Guards: no rule requires a sub-issue, an assignee or `paths:`. One writer in the main checkout passes the push guard (first push prints a warning), the commit guard and `cairn comment`. The worktree identity hook does nothing unless a rostered agent enters a worktree.
- Cost is wrong for a single-session loop in four ways: (a) a session with a title, and a reviewer named `reviewer-<n>`, are treated as unknown teammates, so their rows fall back to the branch at flush time; (b) after the closing commit sets done, the loop no longer counts as open; (c) the flush after `git checkout main` credits the loop's unflushed tail to the milestone; (d) `loop-stats` on a merged issue reads an empty `main..HEAD`, so commits are 0 and the window is the last hour; and it never asks the receiver to flush first.
- The metrics branch was last pushed 2026-12-24: `/work-issue` has no sync step.

Criteria and proof:
1. Guards: `tests/workflow/test_poly281_single_session.py` runs one writer with no sub-issue through the push guard, the commit guard and `cairn comment` in a fixture repository. A table in `work-issue/references/guards.md` names each guard and what it does with one writer; nothing is retired here (the roster still uses them; POLY-283 retires by name).
2. Cost: (a) a name that is not a roster name follows the lead's rules; (b) a done issue on an unmerged branch is still an open loop; (c) a flush caused by a branch change credits the branch that was left; (d) `loop-stats` finds a merged issue's commits and window from its merge commit, and asks for a flush first. Tests in `scripts/cairn/tests/`, each red first, each planted.
3. Skills: the steps of `/finish-feature` and `/merge-pr` that `/work-issue` lacks go into it: a metrics sync script, the dashboard checks when the dashboard changed, the receiver restart written out, milestone close and release as a reference file. The three old skills stay for roster loops and are deleted with the roster (noted on POLY-283).
4. Settings: no change expected.

Decisions:
- The merge-gate script and the STATE question from the 2026-12-25 comment are split out to POLY-296: a different change, and this one is already large.
- The push guard's `process/` leak check stays keyed on a tracker assignee, so it does not run on the session's commits. Named in the table, not changed.
- Tool calls of in-process subagents stay uncounted in `loop-stats`; their tokens are counted.

Expected risk: high (gate, and the tracker's engine). One reviewer on Fable; the Principal's merge word. After the merge the receiver is restarted.
Estimate: 120 minutes, about $35.

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/296. Closes when it merges.
