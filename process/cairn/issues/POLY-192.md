---
id: POLY-192
title: Custodial account create control
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: [POLY-108]
assignee: null
paths: [apps/web/**, docs/**, tests/**, packages/**, process/cairn/reviews/POLY-192/**]
estimate.cost_usd: "45.00"
estimate.gate_cycles: 3
labels: []
priority: null
pr: null
created: 2026-12-06
updated: 2026-12-09
---

A manager or above creates a custodial account (name, institution, kind) from the Custodial Accounts page; the POST API exists from POLY-108 and this adds the control. At this issue's ruling, re-evaluate SECURITY R-41 (full account numbers typed into the name or institution fields; seceng's recommendation was to refuse runs of 7 or more digits) and bring the question to the Principal. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [ ] A manager or above creates a custodial account from the page; a viewer sees no create control.
- [ ] The new account can be the target of a provider_account mapping.
- [ ] The R-41 decision is recorded (refuse, warn or accept) by the Principal; if refusing, the message says why in plain words.
- [ ] Empty, error and validation states are designed first (ux-designer).

## Comments

### @team-lead — 2026-12-09

Feature started. Branch: `feature/poly-192-custodial-account-create`. Standard tier. Started on the Principal's word of 2026-12-10 (drive to completion and merge) because POLY-205's staging check cannot map an account: staging has no custodial account and no page control makes one. R-41 stays the Principal's: the 2026-12-04 decision (no refusing rule) stands in the build unless the Principal changes it; the question is put again at this loop.

### @team-lead — 2026-12-09

R-41 decided by the Principal, 2026-12-10: **B, warn**. When a name or institution holds 7 or more digits in a row, the page shows the message and asks "Save anyway?"; the person may save, and the server accepts as today. The Principal's reason: a rare case, and the person typing accepts the responsibility. Put to the Principal with seceng's and the lead's recommendation of A (refuse) and its cost stated. R-41 stays an accepted risk with the warning added to its controls (security-conditions.md §1, outcome B).
