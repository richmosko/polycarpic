---
id: POLY-79b
title: Tooling: ruling
status: in-progress
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: architect
paths: [process/cairn/reviews/POLY-79/**, process/TRACKER.md, docs/ARCH/index.html, process/cairn/issues/POLY-79b.md]
stage: plan
estimate.cost_usd: "8.00"
estimate.gate_cycles: 2
labels: [tooling]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

The six design questions and the pre-push hook, written as the Principal decided them on 2026-12-02, with each builder's paths and the tests that must be shown red.

## Acceptance criteria

- [ ] `process/cairn/reviews/POLY-79/ruling.md` records each decision, seceng's conditions as adopted, and the red-on-fault tests per item.
- [ ] The ruling names each builder's paths and the build order (server request checks first; pre-push hook last).
- [ ] TRACKER.md says what each guard checks and does not check, in the words seceng's conditions require.