---
id: POLY-310
title: Skill-load hooks: log and edit guard
status: in-progress
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: [workflow, skills]
priority: P1
pr: null
created: 2026-12-29
updated: 2026-12-29
---

Split from POLY-285 (which stays blocked by POLY-283 for the size budgets and trigger checks), by the Principal's word 2026-12-29: "But what enforces you to look at and use those specialists skills?" then "Yes please" to an edit hook pulled ahead of the architecture skills. In the session of POLY-305 the domain skills were never loaded through the Skill tool; nothing enforced work-issue's step 3.

## Acceptance criteria

- [ ] A PostToolUse hook on the Skill tool appends one line per skill use (time, session, skill) to the metrics branch's skill-use log, and metrics_sync pushes it.
- [ ] A PreToolUse hook on Edit, Write and NotebookEdit refuses an edit to a mapped path until each skill mapped to that path has a line in the log for this session, and names the skill to load.
- [ ] The map of paths to skills is one data file, and a test fails when it names a skill that does not exist or a domain skill has no path.
- [ ] An unmapped path, a path outside the checkout or a broken input never blocks an edit.
- [ ] The settings lines are handed to the Principal as one command; nothing in this pull request edits a settings file.
- [ ] work-issue step 3 says what the guard does and does not catch (a write made from the shell is not caught).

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
