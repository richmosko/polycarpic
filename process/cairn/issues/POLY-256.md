---
id: POLY-256
title: CI: chromium shard 2 headroom
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: []
priority: P2
pr: null
created: 2026-12-18
updated: 2026-12-18
---

From POLY-221 (qa-221, reviews/POLY-221/suite-times.md): the chromium-2 CI step runs 6.4 to 7.4 min, 92% of its 8-minute leg-guard line. Split it into a third shard or rebalance, with devops-engineer. Also read the tests/db whole battery trend: 727 s at POLY-204, 762 s at POLY-196, 815 s at POLY-221 against a 900 s local cap (CI runs it in three shards against 15 min).

## Acceptance criteria

- [ ] No chromium CI step runs above 70% of its leg-guard line on three consecutive main runs.
- [ ] The tests/db local battery has a stated plan when it passes 850 s.