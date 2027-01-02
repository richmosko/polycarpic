---
id: POLY-285
title: Guardrails: size budgets, skill-use log, trigger checks
status: done
milestone: POLY-S
parent: null
blocked_by: [POLY-283]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/325
created: 2026-12-25
updated: 2027-01-01
---

Stop the surface growing back, and find skills that do not load.

**Effort:** M.

## Acceptance criteria
- [x] CI fails when CLAUDE.md, a `SKILL.md` or STATE.md passes its size budget. — tests/workflow/test_poly318_workflow_text.py: test_each_file_is_within_its_budget, with tests/workflow/test_cairn_test_boundary.py: test_still_relevant_paths_give_run_true (CLAUDE.md alone runs the job); tests/workflow/test_skill_hooks.py: test_every_skill_file_is_within_the_budget; tests/workflow/test_state_releases_bound.py: test_the_file_is_within_its_budget
- [x] A hook logs each skill use; the hook's settings line is the Principal's commit. — tests/workflow/test_skill_hooks.py: test_a_skill_call_appends_one_line, test_both_skill_hooks_are_wired_to_their_tools, test_the_wiring_check_bites_on_planted_settings; commit 9f44af931
- [x] A check runs each skill's trigger phrases and reports a skill that does not load. — tests/workflow/test_skill_hooks.py: SkillTriggerTests (12 tests); `process/cairn/reviews/POLY-285/triggers-run.md`

## Comments

### @team-lead — 2027-01-01

Plan.

Premise checked against the tree: the log and guard hooks exist (`.claude/hooks/skill_use_log.py`, `skill_guard.py`, POLY-310) but `.claude/settings.json` wires neither; `test_poly318_workflow_text.py` already budgets CLAUDE.md, the role file and WORKFLOW.md; no budget covers STATE.md or a `SKILL.md`; no trigger check exists.

Criteria and proof:
1. Size budgets: `tests/workflow/test_poly285_guardrails.py` (runs in the `cairn` CI job): STATE.md at most 4,000 bytes (3,116 now), every `.claude/skills/*/SKILL.md` at most 16,000 (largest now: work-issue, 15,206). CLAUDE.md stays with the POLY-318 test. A plant per budget.
2. Skill-use log: the hook is merged; the two settings entries (PostToolUse `Skill` -> `skill_use_log.py`, PreToolUse `Edit|Write|NotebookEdit` -> `skill_guard.py`) are the Principal's commit on this branch. A test pins both entries, shown to bite on planted copies.
3. Trigger check: `.claude/skills/testing/scripts/skill_triggers.py` reads `.claude/skills/testing/assets/skill-triggers.json` (phrases per project skill), starts one headless session per phrase with only the Skill tool allowed, reads the stream for the Skill call, and prints `LOADED` or `NOT LOADED` per phrase; exit 1 when a skill loaded on none of its phrases. It costs tokens, so it is run by hand, never in CI. CI holds the structure: every project skill has a phrase (or is listed as typed-only), and the script's reading of a stream is tested on recorded fixtures. One full run is recorded under `process/cairn/reviews/POLY-285/`.

Files: the test, the script, the phrases file, `testing/SKILL.md` (one section), `.claude/settings.json` (the Principal's), the review folder.

Expected risk: high (gate).

Decisions:
- One budget for every skill (16,000), not one per file: a ratchet per file is 27 numbers to maintain.
- Skills a person types by name (`serve`, `cairn`, `open-doc`, the `generate-*` and sweep skills) are listed as typed-only and not run: their load does not depend on a description match.
- A skill that does not load in the recorded run gets its description fixed here only when it is one the loop relies on (those in `skill_paths.json`, `work-issue`, `risk-review`, `security-read`, `verify`); others are reported.

Estimate: 120 minutes, about $25 (the trigger run about $5 of it).

### @team-lead — 2027-01-01

PR opened: https://github.com/richmosko/polycarpic/pull/325. Closes when it merges. Review: five reads, one blocking finding fixed, nothing open at 589f9c73de4f. The plan named a new test file and a Skill-only probe; the tests went into the existing files for their subjects (the testing skill's rule) and the probe has read-only file tools too, because a session told not to start loads no skill.
