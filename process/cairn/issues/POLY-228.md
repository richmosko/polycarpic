---
id: POLY-228
title: Position reconciliation
status: backlog
milestone: POLY-M4a
parent: null
blocked_by: [POLY-67, POLY-72]
assignee: null
labels: [reconciliation]
priority: P2
pr: null
created: 2026-12-15
updated: 2026-12-15
---

Split from POLY-72 on 2026-12-15 (the Principal's decision, Option A): balance reconciliation stays in POLY-72 (POLY-M3a); positions need the lots of POLY-67, so they are reconciled here.

## Acceptance criteria
- [ ] Reconciliation compares each custodial ledger account's positions (lots, POLY-67) to the provider's reported positions and lists the differences.
- [ ] It runs per ledger account under Option C (ARCH §3.6), beside POLY-72's balance comparison.
- [ ] Designed first where it adds a screen; the architect rules the comparison.