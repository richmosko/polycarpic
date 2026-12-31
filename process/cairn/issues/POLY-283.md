---
id: POLY-283
title: Roster retired, workflow text trimmed
status: done
milestone: POLY-S
parent: null
blocked_by: [POLY-281, POLY-282, POLY-292, POLY-293]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/322
created: 2026-12-25
updated: 2026-12-31
---

Remove what the new loop no longer uses.

**Effort:** M.

## Acceptance criteria
- [x] Each role's agent file is a thin backup that names its skill and nothing else; `implementation-lead` is deleted; `mcp-broker` is unchanged; one spawn test shows a thin file starts with its skill. — tests/workflow/test_poly283_backup_agent_files.py: BackupAgentFiles (six tests, five planted faults caught); process/cairn/reviews/POLY-283/spawn-test.md
- [ ] CLAUDE.md, the team-lead role file and WORKFLOW.md describe the new loop only, within stated size budgets. — deferred to POLY-318
- [ ] Team mode is switched off by the Principal's own commit. — deferred to POLY-319
- [ ] `/doctor` is compared with the POLY-275 baseline. — deferred to POLY-319

## Comments

### @team-lead — 2026-12-26

From POLY-293's review: `.claude/agent-memory/seceng/` holds about forty files of the security role's review memory (local, not tracked). The `security-read` skill does not carry them. Before the roster is retired, read them and move what is still true into `security-read` or a `risk-review` checklist; the same goes for each other role's agent memory and its skill.

### @team-lead — 2026-12-26

From POLY-281: `/work-issue` now covers every step of `/start-feature`, `/finish-feature` and `/merge-pr` that is not team work (`.claude/skills/work-issue/references/closing.md`, `scripts/metrics_sync.sh`). The three skills were left in place because roster loops still call them and tests pin their text. Delete them here with the roster, with the tests that pin them (the list is in POLY-281's plan comment and its inventory: test_svelte_check_gate, test_poly184_finish_skip_text, test_poly79_skill_and_brief_text, test_poly224_skill_text, test_poly254_memory_carry, test_check_lead_not_in_worktree's step-0 case, test_poly291's start-feature sentence). Also for this issue: the team-lead role file opens "You orchestrate; you do not execute" and is printed into every session by a SessionStart hook.

### @team-lead — 2026-12-31

Started under `/work-issue`, 2026-12-31. Branch: `feature/poly-283-roster-retired`. Blockers POLY-281, 282, 292, 293 are done.

Inventory: eleven agent files, 186 KB. CLAUDE.md 12.5 KB, the team-lead role file 15 KB, WORKFLOW.md 116 KB. 36 test, hook and CI files name the agent files, the three team skills (`start-feature`, `finish-feature`, `merge-pr`), agent memory or team mode. Settings carry `teammateMode`, two team env lines and hooks on `SendMessage` and `EnterWorktree`.

Plan, in three pull requests so each can be reviewed:
1. Agent files and the three team skills, with the tests and hooks that pin them. Open with the Principal: whether the role files are deleted (criterion 1 as written) or kept as thin backup files that only name their skill, with one spawn test.
2. CLAUDE.md, the role file and WORKFLOW.md rewritten for the one-session loop, each within a stated size budget; the SessionStart role text with them.
3. The 27 roster-only notes read and placed or dropped, and the archive of 2026-12-31 deleted, on the Principal's word.

The Principal's own steps: the settings commit that turns team mode off (one command, handed over), and `/doctor` for the comparison with the POLY-275 baseline.

Expected risk: high (skills, hooks, workflow tests, the role file). Estimate: 4 to 6 hours, about $60 to $90, three CI runs or more.

### @team-lead — 2026-12-31

Decision of the Principal, 2026-12-31: "roles as thin agents with only the skill listed. do the spawn test and delete implementation-lead". Context they gave before it: "The roster still would not normally be used... this is just for backup."

Criterion 1 reworded to match. Mapping (the lead's defaults): architect → architecture; backend-lead → backend; frontend-lead → frontend; devops-engineer → infra; qa-engineer → testing; seceng → security-read; ux-designer → design; product-manager → generate-prd; loop-helper → verify. `mcp-broker` is untouched. No new reviewer file: the reviewer stays a fresh Plan agent briefed from the risk-review brief, so the merge rule does not change.

### @team-lead — 2026-12-31

Split into three issues, one pull request each, because the merge gate reads one issue per pull request: this one keeps the agent files and the team skills; POLY-318 takes the workflow text (criterion 2); POLY-319 takes the roster notes, the archive, team mode and /doctor (criteria 3 and 4). Until POLY-318 merges, CLAUDE.md, the role file and WORKFLOW.md still name the deleted skills.

Also in this pull request, the lead's defaults: `drive` is deleted with the three team skills (it only built a goal line around them); three engine tests that used `implementation-lead` as their real roster member use `devops-engineer`; the dashboard keeps its colour for `implementation-lead`, since 62 token records carry the name. POLY-317 filed for a POLY-281 test that overwrites the live receiver's pid file, found by the full local run.

### @team-lead — 2026-12-31

PR opened: https://github.com/richmosko/polycarpic/pull/322. Closes when it merges.
