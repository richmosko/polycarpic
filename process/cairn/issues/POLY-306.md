---
id: POLY-306
title: Frontend skill, second slice of the domain skills
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/308
created: 2026-12-28
updated: 2026-12-28
---

Second slice of POLY-282 (domain skills, written as gaps show). POLY-304 was worked with no frontend skill and recorded two gaps (a planted fault that did not reach its assertion; `tsc` run directly in `apps/web`). This slice writes the `frontend` skill from those and from the failures the frontend and design teammates recorded in their memory notes, each naming its issue. A lesson with no issue behind it is left out.

POLY-282 stays open for the other domains.

## Acceptance criteria

- [x] `.claude/skills/frontend/SKILL.md` has a trigger description, a Gotchas section, and only rules that cite the issue whose failure they record. — tests/workflow/test_poly306_frontend_skill.py: test_it_is_named_for_its_folder_and_says_when_to_use_it, test_it_is_within_the_size_budget_and_has_gotchas, test_every_rule_cites_the_issue_it_came_from, test_every_issue_it_cites_is_in_the_tracker
- [x] Every repository file the skill names exists, and each name it cites inside a file is still there, checked by a test. — tests/workflow/test_poly306_frontend_skill.py: test_every_file_it_names_exists, test_the_names_it_cites_inside_a_file_are_still_there
- [ ] The skill counts as used only after a real issue loads it. — deferred to POLY-316 (POLY-305 changed a screen file, and its record does not say the skill was loaded)

## Comments

### @team-lead — 2026-12-28

Plan (work-issue, one session). Expected risk: `high` (gate: `.claude/` and `tests/workflow/`); one general reviewer, then the Principal's word.
- Criterion 1: tests/workflow/test_poly306_frontend_skill.py: name and trigger, size budget and Gotchas, every rule cites an issue.
- Criterion 2: the same file: every named path is a file; five names cited inside files are still there.
- Criterion 3 cannot be met in this pull request; deferred to the next issue that changes a screen (POLY-305's icon item).
- Sources: `.claude/agent-memory/frontend-lead/` and `ux-designer/` notes that name an issue, and POLY-304's review. Each mechanism was grepped in the tree before it was written down. Notes about worktrees and hand-offs are left out: the one-session loop has neither.
- The tests were written with the text: the text is the change.
- Estimate: 40 minutes, $10.

### @team-lead — 2026-12-28

Gap recorded from POLY-304 (this session): `pnpm exec tsc --noEmit -p .` run in `apps/web` printed TS2614 on `*.svelte` named imports (`category-picker.ssr.test.ts`, `entities/api.ts`); `pnpm -r typecheck` on the same tree was clean. The check for a screen change is `pnpm -r typecheck`.
First read (reviewer-306, e275196c2): one blocking, the tsc line cited POLY-304, which holds no such record. Fixed: recorded here and cited as such. The POLY-221 zone line is dropped: its source note says it was not checked against the code. The lead sentence's uncited rule is dropped. The test now checks every cited issue is in the tracker and that the five cited names are in both the skill and the file.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/308. Closes when it merges. Criterion 3 is deferred to POLY-305, the next issue that changes a screen.
