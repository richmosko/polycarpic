---
id: POLY-318
title: Workflow text for the one-session loop
status: in-progress
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: null
created: 2026-12-31
updated: 2026-12-31
---

Split from POLY-283, which thinned the agent files and deleted the team skills. CLAUDE.md, `.claude/roles/team-lead.md` and `process/WORKFLOW.md` still describe the roster loop and name `/start-feature`, `/finish-feature`, `/merge-pr` and `/drive`, which no longer exist.

`.claude/agents/mcp-broker.md` was left unchanged and its worktree block still names `/finish-feature` and `/merge-pr`.

Sizes on 2026-12-31: CLAUDE.md 12.5 KB, the role file 15 KB, WORKFLOW.md 116 KB.

## Acceptance criteria

- [ ] CLAUDE.md, the team-lead role file and WORKFLOW.md describe the one-session loop only, each within a size budget stated in the plan.
- [ ] None of the three names a deleted skill or tells the lead to spawn a teammate; the backup agent files are named once, as backup.
- [ ] The tests that pin team wording in those files are removed or rewritten, each named in the pull request.
- [ ] The remaining skills that still speak of teammates (`sweep-memory`, `generate-archdoc`, `generate-prd`) are brought in line.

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
