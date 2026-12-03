---
id: POLY-79c
title: Tooling: tests and gate
status: done
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: qa-engineer
paths: [scripts/cairn/tests/**, tests/workflow/**, process/cairn/reviews/POLY-79/**, process/cairn/issues/POLY-79c.md]
stage: execute
estimate.cost_usd: "35.00"
estimate.gate_cycles: 5
actual.cost_usd: "11.1972"
actual.tokens: 72308507
actual.gate_cycles: 17
actual.wall_clock: 126
ratio: "0.32"
labels: [tooling, bloat]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

Failing tests first for every item of the ruling, each shown red on the fault it names, then the gate.

## Acceptance criteria

- [ ] Every red-on-fault test the ruling lists exists and was shown red at a named sha before the builder's fix.
- [ ] Refusal tests assert the exit code and the path or name in the message; each guard has a positive case.
- [ ] Gate run of CI's exact commands on a quiet machine, recorded in `process/cairn/reviews/POLY-79/gate.md`.