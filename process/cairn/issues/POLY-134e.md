---
id: POLY-134e
title: Follow-ups: forged post, planted faults, gate
status: done
milestone: POLY-M1
parent: POLY-134
blocked_by: []
assignee: qa-engineer
paths: [tests/db/**, apps/web/src/lib/notifications/offer.test.ts, packages/auth/src/client-ip-corpus.test.ts, apps/web/tests/e2e/**, tests/**, process/cairn/reviews/POLY-134/**, process/cairn/issues/POLY-134.md, process/cairn/issues/POLY-134e.md]
stage: execute
estimate.cost_usd: "10.00"
estimate.gate_cycles: 2
actual.cost_usd: "2.9174"
actual.tokens: 17087710
actual.gate_cycles: 4
actual.wall_clock: 46
ratio: "0.29"
labels: [bloat]
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

Inventory rows B3 and B8, the red-run record for every row, and the build gate.

## Acceptance criteria

- [ ] B3: a forged post to the revoke action revokes nothing, shown red with the origin check switched off.
- [ ] B8: each of the four planted faults turns its test red, or the test is changed until it does.
- [ ] `red-run.md` records the red run of every build-now row; `gate.md` names the sha and the commands.