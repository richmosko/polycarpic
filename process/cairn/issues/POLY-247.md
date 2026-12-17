---
id: POLY-247
title: Chain-break notice in the app
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: null
labels: [ledger, security]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

From POLY-189 (POLY-109 follow-up 2), filed on its own by the Principal's cut list, 2026-12-17. Wanted before production.

The verifier finds a break in an entity's hash chain and alerts the operator; nothing in the app tells the entity's owner. Design-first.

## Acceptance criteria
- [ ] The notice is drawn and approved: who sees it, its words, and what they can do.
- [ ] A recorded break shows the notice for that entity only, and a later clean check clears it.
- [ ] What a viewer sees is ruled by seceng.
