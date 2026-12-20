---
id: POLY-254a
title: Memory writes: test and validate
status: in-progress
milestone: POLY-D
parent: POLY-254
blocked_by: []
assignee: qa-engineer
paths: [scripts/**, tests/**, .claude/agents/**, .claude/skills/**, .claude/roles/**, .github/workflows/**, .gitignore, package.json, process/WORKFLOW.md, process/cairn/reviews/POLY-254/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "6.00"
estimate.gate_cycles: 1
labels: []
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The test for POLY-254 first, then Validate and the ticking of its criteria.

## Acceptance criteria
- [ ] A test or recorded trial shows a memory saved in a worktree surviving teardown, red before the build where it can be; every criterion of POLY-254 is ticked with its proof.