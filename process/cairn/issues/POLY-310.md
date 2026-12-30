---
id: POLY-310
title: Skill-load hooks: log and edit guard
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: [workflow, skills]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/314
created: 2026-12-29
updated: 2026-12-29
---

Split from POLY-285 (which stays blocked by POLY-283 for the size budgets and trigger checks), by the Principal's word 2026-12-29: "But what enforces you to look at and use those specialists skills?" then "Yes please" to an edit hook pulled ahead of the architecture skills. In the session of POLY-305 the domain skills were never loaded through the Skill tool; nothing enforced work-issue's step 3.

## Acceptance criteria

- [x] A PostToolUse hook on the Skill tool appends one line per skill use (time, session, skill) to the metrics branch's skill-use log, and metrics_sync pushes it. — tests/workflow/test_skill_hooks.py: test_a_skill_call_appends_one_line, test_the_sync_pushes_the_skill_use_log, test_the_default_log_is_the_main_checkouts_metrics_file
- [x] A PreToolUse hook on Edit, Write and NotebookEdit refuses an edit to a mapped path until each skill mapped to that path has a line in the log for this session, and names the skill to load. — tests/workflow/test_skill_hooks.py: test_a_mapped_path_is_refused_until_its_skill_is_loaded, test_another_sessions_load_does_not_count, test_a_path_under_two_skills_needs_both, test_tests_need_the_testing_skill_on_each_edit_tool, test_an_edit_inside_a_linked_worktree_is_held_to_the_same_map
- [x] The map of paths to skills is one data file, and a test fails when it names a skill that does not exist or a domain skill has no path. — tests/workflow/test_skill_hooks.py: SkillMapTests (four tests)
- [x] An unmapped path, a path outside the checkout or a broken input never blocks an edit. — tests/workflow/test_skill_hooks.py: test_unmapped_paths_bad_input_and_other_tools_pass, test_a_file_in_another_repository_is_not_guarded, test_a_file_that_only_looks_like_a_test_is_not_held
- [x] The settings lines are handed to the Principal as one command; nothing in this pull request edits a settings file. — git diff --stat 89d1517e6..HEAD names no settings file; the command is in the lead's merge question
- [x] work-issue step 3 says what the guard does and does not catch (a write made from the shell is not caught). — .claude/skills/work-issue/SKILL.md: step 3, second paragraph

## Comments

### @team-lead — 2026-12-29

Plan.

Criteria and proof (all in `tests/workflow/test_skill_hooks.py` unless said):
1. Log hook: a Skill call appends one line (time, session, skill); other tools and bad input append nothing. `metrics_sync.sh` names the file: a text test on the script.
2. Guard: an edit to `packages/x.ts` with no line for `backend` exits 2 and names `backend`; with the line it passes; a line from another session does not count; a path under two skills needs both.
3. Map: every skill named exists; every folder in `.claude/skills` is in the map or in its `no_edit_paths` list with a reason.
4. Unmapped path, a path outside the repository, bad JSON, missing log: exit 0.
5. Settings: a test that no file under the diff is a settings file is not possible in-tree; proved by `git diff --stat` in the pull request, and the command is in the pull request body.
6. `work-issue/SKILL.md` step 3 text.

Files: `.claude/hooks/skill_use_log.py`, `.claude/hooks/skill_guard.py`, `.claude/hooks/skill_paths.json`, `tests/workflow/test_skill_hooks.py`, `.claude/skills/work-issue/SKILL.md`, `.claude/skills/work-issue/scripts/metrics_sync.sh`.

Expected risk: high (`.claude/`).

Decisions:
- "Loaded" means a Skill tool call in this session. A file read of SKILL.md does not count: only the tool call shows the badge. Default.
- The log is `process/cairn/metrics/skill-use.jsonl` in the main checkout (the metrics branch), one file for the guard and for the later "which skills never load" check of POLY-285.
- The guard fails open on any error, as `message_cap.py` does: a broken hook must not stop all edits.
- A file needs every skill its path maps to (a test under `packages/` needs backend and testing).
- verify, risk-review and security-read map to no edit path (post-merge and reviewer skills); devops build work under `infra/` has no skill yet: gap noted for POLY-282.
- Not caught, stated in the skill: a write from the shell; a skill loaded before a compaction; a subagent's edit when the lead loaded the skill.

Estimate: 75 minutes, $15.

### @team-lead — 2026-12-29

PR opened: https://github.com/richmosko/polycarpic/pull/314. Closes when it merges. Review: three reads, one blocking finding (linked worktree passed the guard), fixed; record in process/cairn/reviews/POLY-310/review.md. Gaps for step 8: (1) the testing skill's 'neighbouring guard' gotcha (POLY-296) was missed again in a fixture, and caught by plant_fault.py as two survivors, so it is enforced by the plant run; (2) no domain skill covers infra/ build work.
