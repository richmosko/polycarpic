---
id: POLY-291
title: Reviewer on Fable for high-risk changes
status: in-progress
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P3
pr: null
created: 2026-12-26
updated: 2026-12-26
---

The review of a high-risk change should run on the most capable model whatever model the main session runs on. Today the pilot's reviewer inherits the session's model, and the roster's reviewers (`architect`, `seceng`) are pinned to Opus in their agent files, so a Full loop is reviewed on Opus even from a Fable session. Asked for by the Principal, 2026-12-26.

## Acceptance criteria
- [ ] In the pilot flow, the reviewer of a change the risk script calls `high` is started on Fable; a `reviewed` change keeps the session's model.
- [ ] In a Full-tier roster loop, `architect` and `seceng` are started on Fable; Standard and Light loops are unchanged.

## Comments

### @team-lead — 2026-12-26

Plan (`/work-issue`, the pilot flow; not one of the three POLY-280 pilot issues).

- Criterion 1: one sentence in `.claude/skills/risk-review/SKILL.md`, author step 2. Proof: `tests/workflow/test_poly291_reviewer_model.py`.
- Criterion 2: one rule under WORKFLOW's Loop tiers and one line in `/start-feature` step 6. Proof: the same file.
- No agent file is pinned to Fable: the rule is per loop, so Standard and Light loops keep their cost. The same test file holds that.
- Files: the two skills, `process/WORKFLOW.md`, `process/DECISIONS.md`, the test. Expected risk: high (`.claude/`), so a fresh reviewer on Fable and the Principal's merge word.
- Rides along: the pilot record for POLY-259 on its issue.
- Estimate: 30 minutes, about $4.
