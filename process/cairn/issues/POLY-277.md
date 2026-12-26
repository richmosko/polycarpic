---
id: POLY-277
title: work-issue skill
status: done
milestone: POLY-S
parent: null
blocked_by: [POLY-276]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/286
created: 2026-12-25
updated: 2026-12-25
---

The loop as one skill: plan on the issue, red, green, review by tier, PR, close. It replaces the orchestration in `/start-feature`, `/finish-feature` and `/merge-pr` for a session with no teammates.

**Effort:** M.

## Acceptance criteria
- [ ] `/work-issue POLY-n` takes one issue from plan to an open, green PR in one session with no teammate spawned. — deferred to POLY-280
- [x] The risk answer decides the steps (`risk.py`, in place of a tier named by hand), and the skill names which other skill it loads at each step. — .claude/skills/work-issue/SKILL.md steps 3, 4 and 6; tests/workflow/test_poly277_risk.py; tests/workflow/test_poly277_pilot_skill_text.py: test_the_merge_rule_in_work_issue_reads_the_script_and_asks_on_high
- [x] The closing commit and the merge question behave as they do today for a high-risk change; a low-risk change merges on green (DECISIONS 2026-12-25, POLY-276). — .claude/skills/work-issue/SKILL.md steps 5 and 6; tests/workflow/test_poly277_pilot_skill_text.py: test_the_merge_rule_in_work_issue_reads_the_script_and_asks_on_high
- [x] `SKILL.md` is under 500 lines; detail sits in `references/` and scripts. — tests/workflow/test_poly277_pilot_skill_text.py: test_each_skill_is_within_its_size_budget_and_has_gotchas

## Comments

### @team-lead — 2026-12-25

Started. Branch: `feature/poly-277-pilot-skills` (POLY-277, POLY-278 and POLY-279 share one branch and one PR; lead only, no teammates).

### @team-lead — 2026-12-25

Criterion 1 can only be shown by running a real issue through the skill; that is the pilot, POLY-280. The skill is named in three more places than planned: the review skill is `risk-review` (the built-in `/security-review` already has the other name), and the tier is replaced by `risk.py`'s answer, so the choice of review and merge rule is a script's and not the session's.

### @team-lead — 2026-12-25

PR opened: https://github.com/richmosko/polycarpic/pull/286. Closes when it merges. Review record: process/cairn/reviews/POLY-277/review.md (two fresh reviewers; eight blocking findings, all fixed).
