---
id: POLY-283
title: Roster retired, workflow text trimmed
status: backlog
milestone: POLY-S
parent: null
blocked_by: [POLY-281, POLY-282, POLY-292, POLY-293]
assignee: null
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-26
---

Remove what the new loop no longer uses.

**Effort:** M.

## Acceptance criteria
- [ ] The agent files are deleted except the reviewer and `mcp-broker`.
- [ ] CLAUDE.md, the team-lead role file and WORKFLOW.md describe the new loop only, within stated size budgets.
- [ ] Team mode is switched off by the Principal's own commit.
- [ ] `/doctor` is compared with the POLY-275 baseline.

## Comments

### @team-lead — 2026-12-26

From POLY-293's review: `.claude/agent-memory/seceng/` holds about forty files of the security role's review memory (local, not tracked). The `security-read` skill does not carry them. Before the roster is retired, read them and move what is still true into `security-read` or a `risk-review` checklist; the same goes for each other role's agent memory and its skill.

### @team-lead — 2026-12-26

From POLY-281: `/work-issue` now covers every step of `/start-feature`, `/finish-feature` and `/merge-pr` that is not team work (`.claude/skills/work-issue/references/closing.md`, `scripts/metrics_sync.sh`). The three skills were left in place because roster loops still call them and tests pin their text. Delete them here with the roster, with the tests that pin them (the list is in POLY-281's plan comment and its inventory: test_svelte_check_gate, test_poly184_finish_skip_text, test_poly79_skill_and_brief_text, test_poly224_skill_text, test_poly254_memory_carry, test_check_lead_not_in_worktree's step-0 case, test_poly291's start-feature sentence). Also for this issue: the team-lead role file opens "You orchestrate; you do not execute" and is printed into every session by a SessionStart hook.
