---
id: POLY-170f
title: Auth memory limits and alert
status: done
milestone: POLY-M1
parent: POLY-170
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-170f.md, process/cairn/issues/POLY-170.md, process/cairn/reviews/POLY-170/**, infra/**, .github/**, docs/INFRA/**, tests/infra/**, tests/ci/**]
stage: execute
estimate.cost_usd: "12.00"
estimate.tokens: 20000000
estimate.gate_cycles: 2
actual.cost_usd: "10.8536"
actual.tokens: 61490031
actual.gate_cycles: 1
actual.wall_clock: 111
ratio: "0.90"
labels: []
priority: null
pr: null
created: 2026-11-29
updated: 2026-11-29
---

Measure the real auth service on amd64 at the cap, set the staging and production mem_limit with at least 32 MiB spare, add the CI check that keeps it there, and make an OOM restart of auth raise an alert; record in INFRA.