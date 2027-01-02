---
id: POLY-285
title: Guardrails: size budgets, skill-use log, trigger checks
status: in-progress
milestone: POLY-S
parent: null
blocked_by: [POLY-283]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2027-01-01
---

Stop the surface growing back, and find skills that do not load.

**Effort:** M.

## Acceptance criteria
- [ ] CI fails when CLAUDE.md, a `SKILL.md` or STATE.md passes its size budget.
- [ ] A hook logs each skill use; the hook's settings line is the Principal's commit.
- [ ] A check runs each skill's trigger phrases and reports a skill that does not load.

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
