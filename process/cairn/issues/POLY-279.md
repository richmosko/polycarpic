---
id: POLY-279
title: security-review skill and reviewer subagent
status: in-progress
milestone: POLY-S
parent: null
blocked_by: [POLY-276]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-25
---

Keep an independent read where it matters: a read-only reviewer in a fresh context that gets the diff and the criteria but not the author's reasoning.

**Effort:** M.

## Acceptance criteria
- [ ] Per-surface checklists (auth, tenancy and RLS, ledger posting, secrets, imports, box operations) sit in `references/`.
- [ ] `.claude/agents/reviewer.md` is read-only and returns findings marked blocking or not.
- [ ] Run against the POLY-269 diff with its two known surviving faults planted, the reviewer or the planted-fault script finds both.

## Comments

### @team-lead — 2026-12-25

Started. Branch: `feature/poly-277-pilot-skills` (POLY-277, POLY-278 and POLY-279 share one branch and one PR; lead only, no teammates).
