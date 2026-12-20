---
id: POLY-254b
title: Memory writes: cause and build
status: in-progress
milestone: POLY-D
parent: POLY-254
blocked_by: []
assignee: implementation-lead
paths: [scripts/**, tests/**, .claude/agents/**, .claude/skills/**, .claude/roles/**, .github/workflows/**, .gitignore, package.json, process/WORKFLOW.md, process/cairn/reviews/POLY-254/**, process/cairn/issues/**]
stage: execute
estimate.cost_usd: "12.00"
estimate.gate_cycles: 1
labels: []
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-20
---

Name the cause of the refusal with evidence, then write the chosen route into the agent definitions and the teardown steps.

## Acceptance criteria
- [ ] The cause is named with its evidence before any edit; the build passes qa's test and seceng's review.