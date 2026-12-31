---
id: POLY-318
title: Workflow text for the one-session loop
status: todo
milestone: POLY-S
parent: null
blocked_by: []
assignee: null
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
