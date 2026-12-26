---
id: POLY-255
title: Box memory caps measured
status: in-progress
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P2
pr: null
created: 2026-12-18
updated: 2026-12-25
---

The container memory caps on the one box are overcommitted on paper: long-running services sum to 7,360 MB of 8,192, and with the one-shot containers at their caps (migrate 512, operator 256, backup 256, uploader 128) the total is 8,512 MB. Only the auth and parser caps rest on a measurement (POLY-196 memory.md). Staging uses under 1 GB.

## Acceptance criteria
- [ ] Each service's peak is measured under a stated load and recorded.
- [ ] Caps are set from the measurements, and the sum with every one-shot container at its cap fits the box with stated headroom.
- [ ] INFRA states the budget and what happens when it is exceeded.

Found in POLY-196 by devops-engineer. Do before production carries real load.

## Comments

### @team-lead — 2026-12-25

Started with /work-issue (POLY-280 pilot, issue 1). Branch `feature/poly-255-box-memory-caps`. First read of the box: process/cairn/reviews/POLY-255/box-read.md.

Premise check: the box has 7,751 MiB, not 8,192. Caps: long-running 7,360, one-shots 1,152, host about 720 in use: 9,232 against 7,751. No load tool exists for web, worker or postgres, and production is not provisioned, so its caps cannot be measured.

Plan is held on one Principal decision: the size of the production box (an outside-provider cost), which decides whether caps are cut or left.
