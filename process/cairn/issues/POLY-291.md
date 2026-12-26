---
id: POLY-291
title: Reviewer on Fable for high-risk changes
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/290
created: 2026-12-26
updated: 2026-12-26
---

The review of a high-risk change should run on the most capable model whatever model the main session runs on. Today the pilot's reviewer inherits the session's model, and the roster's reviewers (`architect`, `seceng`) are pinned to Opus in their agent files, so a Full loop is reviewed on Opus even from a Fable session. Asked for by the Principal, 2026-12-26.

## Acceptance criteria
- [x] In the pilot flow, the reviewer of a change the risk script calls `high` is started on Fable; a `reviewed` change keeps the session's model. — tests/workflow/test_poly291_reviewer_model.py: test_the_pilot_reviewer_of_a_high_change_is_started_on_fable
- [x] In a Full-tier roster loop, `architect` and `seceng` are started on Fable; Standard and Light loops are unchanged. — tests/workflow/test_poly291_reviewer_model.py: test_a_full_roster_loop_starts_architect_and_seceng_on_fable, test_a_loop_that_rises_to_full_gets_fresh_reviewers_on_fable, test_no_agent_file_is_pinned_to_fable

## Comments

### @team-lead — 2026-12-26

Plan (`/work-issue`, the pilot flow; not one of the three POLY-280 pilot issues).

- Criterion 1: one sentence in `.claude/skills/risk-review/SKILL.md`, author step 2. Proof: `tests/workflow/test_poly291_reviewer_model.py`.
- Criterion 2: one rule under WORKFLOW's Loop tiers and one line in `/start-feature` step 6. Proof: the same file.
- No agent file is pinned to Fable: the rule is per loop, so Standard and Light loops keep their cost. The same test file holds that.
- Files: the two skills, `process/WORKFLOW.md`, `process/DECISIONS.md`, the test. Expected risk: high (`.claude/`), so a fresh reviewer on Fable and the Principal's merge word.
- Rides along: the pilot record for POLY-259 on its issue.
- Estimate: 30 minutes, about $4.

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/290. Closes when it merges. Two reviewer reads on Fable: one blocking finding, fixed; seven planted faults caught (`reviews/POLY-291/`).
