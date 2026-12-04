---
id: POLY-108g
title: Drill: ledger trigger list to 20
status: done
milestone: POLY-M2
parent: POLY-108
blocked_by: []
assignee: devops-engineer
paths: [infra/backup/restore-lib.sh, tests/infra/backup/**, docs/INFRA/**, process/cairn/reviews/POLY-108/**]
stage: execute
estimate.cost_usd: "10.00"
estimate.gate_cycles: 2
actual.cost_usd: "0.4150"
actual.tokens: 635462
actual.gate_cycles: 1
actual.wall_clock: 56
ratio: "0.04"
labels: []
priority: P2
pr: null
created: 2026-12-04
updated: 2026-12-04
---

devops-engineer on POLY-108: `LEDGER_TRIGGERS` gains the parent lock and the seed trigger, the PASS count goes 18 to 20, with the texts of security-conditions S3.4.

## Acceptance criteria

- [ ] The backup suite is green with the two new fault rows shown red on the fault.