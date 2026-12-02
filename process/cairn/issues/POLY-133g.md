---
id: POLY-133g
title: Selector: e2e step fits its cap
status: done
milestone: POLY-M1
parent: POLY-133
blocked_by: []
assignee: devops-engineer
paths: [.github/workflows/**, tests/ci/**, tests/workflow/**, infra/ci/**, apps/web/playwright.config.ts, docs/INFRA/**, process/cairn/issues/POLY-133g.md, process/cairn/reviews/POLY-133/**]
stage: execute
estimate.cost_usd: "15.00"
estimate.gate_cycles: 2
actual.cost_usd: "1.4054"
actual.tokens: 6365555
actual.gate_cycles: 3
actual.wall_clock: 92
ratio: "0.09"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

The `unit` job's "Web e2e" step timed out at 10 minutes with 172 of 203 tests run (run 46759908927); it was at 560–576 s before this loop. Split the suite so every e2e step finishes well inside its cap.

## Acceptance criteria

- [ ] All 203+ e2e tests run in CI and each e2e step finishes with at least 2 minutes of its 10-minute cap unused, shown on a workflow_dispatch run of this branch.
- [ ] The `app` aggregate and the required `cairn` check behave as before; `tests/ci` and `tests/workflow` pins are updated and green.
- [ ] INFRA states the new shape as current behaviour.
