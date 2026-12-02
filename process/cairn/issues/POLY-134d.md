---
id: POLY-134d
title: Follow-ups: bidi guard in CI
status: done
milestone: POLY-M1
parent: POLY-134
blocked_by: []
assignee: devops-engineer
paths: [infra/ci/**, tests/ci/**, tests/workflow/**, .github/workflows/**, process/cairn/reviews/POLY-129/arch-review.md, process/cairn/reviews/POLY-129/security-review.md, docs/INFRA/**, process/cairn/issues/POLY-134d.md]
stage: execute
estimate.cost_usd: "6.00"
estimate.gate_cycles: 2
actual.cost_usd: "1.1080"
actual.tokens: 5647398
actual.gate_cycles: 3
actual.wall_clock: 19
ratio: "0.18"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Inventory row B6: the CI guard against literal bidirectional control characters, with the two POLY-129 review files rewritten in the same commit.

## Acceptance criteria

- [ ] The `guard` job fails on a planted U+202E and passes on its ASCII escape; it was red on the tree before the two review files were rewritten.
- [ ] The guard's own test builds each character at run time.
- [ ] INFRA states the guard as current behaviour.