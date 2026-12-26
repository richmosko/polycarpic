---
id: POLY-278
title: testing skill and planted-fault script
status: in-progress
milestone: POLY-S
parent: null
blocked_by: [POLY-276]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-25
---

With one context writing tests and code, red-first has to be proven by a script, not by who wrote what.

**Effort:** M.

## Acceptance criteria
- [x] The skill states the TDD loop, the fixtures and which suite runs for which area. — .claude/skills/testing/SKILL.md, references/suites.md, references/fixtures.md; tests/workflow/test_poly277_pilot_skill_text.py: test_every_repository_path_a_checklist_names_exists
- [x] A script plants a named fault, runs the named tests and fails when none goes red. — tests/workflow/test_poly278_plant_fault.py: test_a_fault_no_test_sees_survives (23 tests; 16 planted faults caught, process/cairn/reviews/POLY-277/plants.md)
- [x] Gotchas are seeded from the qa-engineer memory store, each checked against the tree. — .claude/skills/testing/SKILL.md: Gotchas (19 lines; named paths checked by test_every_repository_path_a_checklist_names_exists where they are whole paths)

## Comments

### @team-lead — 2026-12-25

Started. Branch: `feature/poly-277-pilot-skills` (POLY-277, POLY-278 and POLY-279 share one branch and one PR; lead only, no teammates).
