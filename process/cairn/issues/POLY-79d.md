---
id: POLY-79d
title: Tooling: security review
status: in-progress
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: seceng
paths: [process/cairn/reviews/POLY-79/**, process/cairn/issues/POLY-79d.md]
stage: review
estimate.cost_usd: "18.00"
estimate.gate_cycles: 3
labels: [tooling]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

Security read of the ruling and review of each build at its sha.

## Acceptance criteria

- [ ] `process/cairn/reviews/POLY-79/security-read.md` holds the three reads of the draft ruling.
- [ ] Each build sub-issue is reviewed at an exact sha, with conditions met or named open.
- [ ] The local-server request checks are confirmed by a request sent from a foreign origin.