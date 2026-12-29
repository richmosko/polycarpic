---
id: POLY-306
title: Frontend skill, second slice of the domain skills
status: in-progress
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---

Second slice of POLY-282 (domain skills, written as gaps show). POLY-304 was worked with no frontend skill and recorded two gaps (a planted fault that did not reach its assertion; `tsc` run directly in `apps/web`). This slice writes the `frontend` skill from those and from the failures the frontend and design teammates recorded in their memory notes, each naming its issue. A lesson with no issue behind it is left out.

POLY-282 stays open for the other domains.

## Acceptance criteria

- [ ] `.claude/skills/frontend/SKILL.md` has a trigger description, a Gotchas section, and only rules that cite the issue whose failure they record.
- [ ] Every repository file the skill names exists, and each name it cites inside a file is still there, checked by a test.
- [ ] The skill counts as used only after a real issue loads it.

## Comments

### @team-lead — 2026-12-28

Plan (work-issue, one session). Expected risk: `high` (gate: `.claude/` and `tests/workflow/`); one general reviewer, then the Principal's word.
- Criterion 1: tests/workflow/test_poly306_frontend_skill.py: name and trigger, size budget and Gotchas, every rule cites an issue.
- Criterion 2: the same file: every named path is a file; five names cited inside files are still there.
- Criterion 3 cannot be met in this pull request; deferred to the next issue that changes a screen (POLY-305's icon item).
- Sources: `.claude/agent-memory/frontend-lead/` and `ux-designer/` notes that name an issue, and POLY-304's review. Each mechanism was grepped in the tree before it was written down. Notes about worktrees and hand-offs are left out: the one-session loop has neither.
- The tests were written with the text: the text is the change.
- Estimate: 40 minutes, $10.
