---
id: POLY-72
title: Custodial-account reconciliation
status: backlog
milestone: POLY-M3a
parent: null
blocked_by: [POLY-191]
assignee: null
labels: []
priority: null
pr: null
created: 2026-09-27
updated: 2026-12-15
---

PRD §5 FR. Kickoff §2.6, first initiative. Source: docs/PRD/index.html

## Acceptance criteria

- [ ] Reconciliation compares each custodial ledger account to the provider's reported balances (Option C) and lists differences. Positions are reconciled in POLY-228 (POLY-M4a), after the lots of POLY-67.
- [ ] Optional: the prepaid-tax sub-account compared against the authority's account transcript (ARCH §4.5).

## Comments

### @architect — 2026-11-08

Decomposition 2026-11-08: reconciliation runs per ledger account under Option C (ARCH §3.6).

### @team-lead — 2026-12-15

Split on 2026-12-15, the Principal's decision (Option A): this issue keeps balance reconciliation in POLY-M3a; position reconciliation is POLY-228 in POLY-M4a, after the lots of POLY-67.
