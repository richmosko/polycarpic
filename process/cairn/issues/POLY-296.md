---
id: POLY-296
title: Merge gate as a script
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/298
created: 2026-12-26
updated: 2026-12-27
---

From POLY-277's reviews, carried on POLY-281 and split out of it. `/work-issue` step 6 is prose: the state is CLEAN, `risk.py` ran on the pull request's own head, the origin issue reads done, `review.md` names a reviewed sha, and every read's sha is the head or everything since is low.

**Effort:** M.

## Acceptance criteria
- [x] A script answers `merge`, `ask` or `refused` for a pull request number from those facts, read live; a traceback or exit 2 is a refusal. — tests/workflow/test_poly296_merge_gate.py: classes Answers, ThePullRequest, TheChecks; test_gh_failing_or_answering_nonsense_is_exit_2_and_reads_refused
- [x] `review.md` has one fixed place for each reviewer's reviewed sha, and the script reads it; two reviewers, two shas. — tests/workflow/test_poly296_merge_gate.py: class TheReviewRecord; test_each_read_is_checked_on_its_own
- [x] Decide whether the closing edit to `process/STATE.md` (low, and printed into every session at start) is checked: the default to judge is that the script refuses a STATE change outside the Active Feature block. — decided as the default, and the block itself is held to one closing line and at most one Next line; tests/workflow/test_poly296_merge_gate.py: test_a_state_change_outside_the_active_feature_block_is_refused, test_a_second_next_line_is_refused
- [x] `/work-issue` step 6 runs the script; tests and planted faults. — tests/workflow/test_poly296_merge_gate.py: class SkillText; process/cairn/reviews/POLY-296/plants.json (51 of 51 caught)

## Comments

### @team-lead — 2026-12-27

Plan (`/work-issue`, one session).

**Criteria and their tests** (all in `tests/workflow/test_poly296_merge_gate.py`, run in fixture repositories with a fake `gh`):
1. `merge_gate.py <pr>` prints `merge`, `ask` or `refused` first, reasons after. Tests: one per fact that can refuse (not open, not CLEAN, a check not green, checkout not at the head, dirty tree, origin issue not done, risk unreadable), the three answers, and a crash or exit 2 counted as a refusal.
2. `review.md` gets a fixed block, `## Reviewed shas`, one line per reviewer (`- general: <sha>`, `- security: <sha>`) and `- blocking open: none`. Tests: missing block, missing reviewer, a sha that is not an ancestor of the head, a read older than the head with a non-low change since, the security line required exactly when the risk answer names a security surface or `docs/SECURITY/`.
3. STATE: decided as the default. The script refuses a change to `process/STATE.md` outside the Active Feature block, and refuses a block that does not name the issue and the pull request as merged. Tests for both.
4. `/work-issue` step 6 and `risk-review` step 4 name the script and the block; text tests; planted faults in `process/cairn/reviews/POLY-296/plants.json`.

**Files:** `.claude/skills/work-issue/scripts/merge_gate.py` (new), `.claude/skills/work-issue/SKILL.md`, `.claude/skills/risk-review/SKILL.md`, `tests/workflow/test_poly296_merge_gate.py` (new), `tests/workflow/test_poly277_pilot_skill_text.py` (its step 6 text pin changes with the step), tracker and STATE.

**Expected risk:** `high` (gate: `.claude/`, `tests/workflow/`). One reviewer on Fable; no security surface, so no second reviewer. The Principal's word at the merge.

**Decisions:**
- The script only answers; it never merges. Exit 0 `merge`, 3 `ask`, 1 `refused`, 2 error, so `merge_gate.py n && gh pr merge n` can only run on `merge`.
- It calls `risk.py` as a program and reads its first line; a non-zero exit from it is a refusal, stricter than treating it as high.
- A `high` answer is never turned into `merge` by a flag: the Principal's word stays outside the script.
- It requires every check on the pull request to be green or skipped, not only the required one, since nothing merges red.
- Older review records are not rewritten; the block is required from this issue on.
- POLY-295 is not on this branch: it changes `ci.yml` and would share this branch's review and decision.

**Estimate:** 90 minutes, $15.

### @team-lead — 2026-12-27

PR opened: https://github.com/richmosko/polycarpic/pull/298. Closes when it merges.

Capture: a guard whose test also trips a neighbouring guard is not isolated (the "text after a sha" plant survived); the reviewer found one constructible wrong answer the plants could not, since no test fed a tab in a path. Limit kept: a read goes stale when `main` is merged into the branch, unless all of it is low. Not exercised: that `--match-head-commit` refuses a moved head.
