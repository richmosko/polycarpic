---
id: POLY-133d
title: Selector: tests
status: done
milestone: POLY-M1
parent: POLY-133
blocked_by: []
assignee: qa-engineer
paths: [apps/web/src/lib/shell/*.test.ts, apps/web/src/routes/*.test.ts, apps/web/vitest.config.ts, apps/web/tests/e2e/**, tests/**, process/cairn/issues/POLY-133d.md, process/cairn/reviews/POLY-133/**]
stage: execute
estimate.cost_usd: "15.00"
estimate.gate_cycles: 2
actual.cost_usd: "3.5189"
actual.tokens: 19656031
actual.gate_cycles: 11
actual.wall_clock: 76
ratio: "0.23"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

The tests of ruling R11 (`reviews/POLY-133/ruling.md`), each shown red on its fault first, then the build gate on the built sha.

## Acceptance criteria

- [ ] `shell-data.test.ts` is published red before any build, and the thin slice goes green before the rest is written.
- [ ] Every R11 case exists and each security case (S4–S8, S12–S14) was shown red.
- [ ] The gate record names the sha, the commands run and the e2e time against `main`.
