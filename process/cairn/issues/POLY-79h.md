---
id: POLY-79h
title: Tooling: test guard and ingest
status: todo
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: devops-engineer
paths: [.claude/hooks/**, scripts/cairn/loop_stats.py, scripts/cairn/ingest_ci_runs.py, .claude/skills/**, .claude/agents/**, process/WORKFLOW.md, process/cairn/issues/POLY-79h.md]
stage: execute
estimate.cost_usd: "13.00"
estimate.gate_cycles: 2
labels: [tooling]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

The test-run guard's allow-list, CI timings ingest, per-runner comparison, the load-sensitive test, and the skill and brief text.

## Acceptance criteria

- [ ] The test-run guard passes exactly the discover start dirs CI runs, checks every invocation on a line, and refuses more than one start dir.
- [ ] /finish-feature ingests the branch's CI test-run artifacts into the metrics file.
- [ ] loop-stats compares suite time per runner.
- [ ] The watchdog attribution test passes under load.
- [ ] merge-pr and finish-feature say the lead commits only from the main checkout; briefs say the git name is the role name.