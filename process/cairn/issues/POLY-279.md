---
id: POLY-279
title: security-review skill and reviewer subagent
status: done
milestone: POLY-S
parent: null
blocked_by: [POLY-276]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/286
created: 2026-12-25
updated: 2026-12-25
---

Keep an independent read where it matters: a read-only reviewer in a fresh context that gets the diff and the criteria but not the author's reasoning.

**Effort:** M.

## Acceptance criteria
- [x] Per-surface checklists (auth, tenancy and RLS, ledger posting, secrets, imports, migrations, box operations) sit in `references/`. — tests/workflow/test_poly277_pilot_skill_text.py: test_every_surface_the_risk_script_can_print_has_a_row_in_the_review_skill
- [x] The reviewer is a fresh `Plan` agent (no edit tools) started from `assets/reviewer-brief.md`, and returns findings marked blocking or note. A dedicated agent file waits for POLY-281: every file in `.claude/agents/` must carry the worktree protocol block (`test_agent_worktree_protocol_block.py`), which a read-only reviewer cannot follow. — .claude/skills/risk-review/SKILL.md; process/cairn/reviews/POLY-279/trial.md
- [x] Run against the POLY-269 diff with its two known surviving faults planted, the reviewer or the planted-fault script finds both. — process/cairn/reviews/POLY-279/trial.md: the script reports both SURVIVED at 332fb9966 and both CAUGHT on main; the reviewer names the `git_hash` gap and explains why the other is masked

## Comments

### @team-lead — 2026-12-25

Started. Branch: `feature/poly-277-pilot-skills` (POLY-277, POLY-278 and POLY-279 share one branch and one PR; lead only, no teammates).

### @team-lead — 2026-12-25

PR opened: https://github.com/richmosko/polycarpic/pull/286. Closes when it merges. Review record: process/cairn/reviews/POLY-277/review.md (two fresh reviewers; eight blocking findings, all fixed).
