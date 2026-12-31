---
id: POLY-318
title: Workflow text for the one-session loop
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/323
created: 2026-12-31
updated: 2026-12-31
---

Split from POLY-283, which thinned the agent files and deleted the team skills. CLAUDE.md, `.claude/roles/team-lead.md` and `process/WORKFLOW.md` still describe the roster loop and name `/start-feature`, `/finish-feature`, `/merge-pr` and `/drive`, which no longer exist.

`.claude/agents/mcp-broker.md` was left unchanged and its worktree block still names `/finish-feature` and `/merge-pr`.

Sizes on 2026-12-31: CLAUDE.md 12.5 KB, the role file 15 KB, WORKFLOW.md 116 KB.

## Acceptance criteria

- [x] CLAUDE.md, the team-lead role file and WORKFLOW.md describe the one-session loop only, each within a size budget stated in the plan. — tests/workflow/test_poly318_workflow_text.py: test_each_file_is_within_its_budget, test_the_role_file_opens_with_the_one_session_loop, test_workflow_keeps_the_rules_the_loop_rests_on
- [x] None of the three names a deleted skill or tells the lead to spawn a teammate; the backup agent files are named once, as backup. — tests/workflow/test_poly318_workflow_text.py: test_none_of_the_three_names_a_deleted_skill, test_none_of_the_three_tells_the_lead_to_spawn_a_role, test_the_backup_files_are_named_as_backup
- [x] The tests that pin team wording in those files are removed or rewritten, each named in the pull request. — pull request #323, section "Tests removed or rewritten"; the suite is green in `pnpm pre-pr` on 5c2abdc12f25
- [x] The remaining skills that still speak of teammates (`sweep-memory`, `generate-archdoc`, `generate-prd`) are brought in line. — tests/workflow/test_poly318_workflow_text.py: test_none_of_the_three_or_the_six_skills_speaks_of_a_team, test_no_role_is_named_as_an_actor

## Comments

### @team-lead — 2026-12-31

Plan.

Criteria and their proof:
1. The three files describe the one-session loop only, within budgets: a new test `tests/workflow/test_poly318_workflow_text.py` holds each file under its budget. Budgets: CLAUDE.md 8,000 bytes (now 12,510), `.claude/roles/team-lead.md` 8,000 (now 15,086), `process/WORKFLOW.md` 60,000 (now 116,208).
2. None names a deleted skill or tells the lead to spawn a teammate; the backup agent files are named once: the same test, by scan, with planted faults.
3. Tests that pin team wording are removed or rewritten, each named in the pull request. Seventeen test files read these three files today.
4. `sweep-memory`, `generate-archdoc`, `generate-prd` brought in line: the scan covers them.

What goes from WORKFLOW.md: Team coordination (28.7 KB), Goal-driven loop, Session Cycles, Loop helper, Team instantiation, most of Tuning Agents and of the Implement and Validate phase text. A rule in those sections that is still true and is in no skill is moved to the skill that should hold it, and listed in the pull request; the rest is dropped. What stays: phase model, project configuration, artifact map, doc rules, version control and the tracker, estimation, metrics, versioning, components, imports, decision logging, release, deployment, the temp buffer, the MCP broker, no shell sandbox, the reviewer model rule.

CLAUDE.md: the Team agents section becomes three lines (the loop is `work-issue`; the agent files are backup; the broker). The role file opens with what the lead does in a one-session loop, not "You orchestrate; you do not execute".

Decisions (defaults): the role file keeps its SessionStart print; team mode's settings stay as they are (POLY-319, the Principal's commit), so the text says team mode is unused, not removed. `mcp-broker.md` keeps its text except the two lines that name deleted skills.

Expected risk: high (gate). Estimate: 3 to 4 hours, $40 to $60, two CI runs.

### @team-lead — 2026-12-31

Two changes to the plan, the lead's defaults.

1. `mcp-broker.md` is not touched here. Its text names the deleted skills inside the worktree protocol block, which works with the `EnterWorktree` hook and the `extensions.worktreeConfig` settings line; changing one without the others would leave them out of step. It is a criterion on POLY-319, with the settings change.
2. The dispatched full CI run before a pull request (`gate=full`, DECISIONS 2026-12-09) is not carried into the new text. `work-issue` opens the pull request and the merge gate reads that pull request's own run on its head, which is the run the 2026-12-09 entry already names as the only one that must be green. `db_gate.py --dispatch` stays for database changes. This goes to the Principal at the merge question.

19 rules from the deleted sections were still true and in no skill (sift by a subagent, checked by grep): 18 are placed in `work-issue`, `testing`, `frontend` and `risk-review`, and one is the item above.

### @team-lead — 2026-12-31

PR opened: https://github.com/richmosko/polycarpic/pull/323. Closes when it merges. Review: three reads, one blocking finding fixed, nothing open at 5c2abdc12f25.
