---
id: POLY-250
title: Export checker for owners
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: null
labels: [ledger, security]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-16
---

From POLY-189 (POLY-110, seceng O1 and the browser hash idea), filed on its own by the Principal's cut list, 2026-12-17. Wanted before 1.0.

Today checking an export without trusting the server needs a programmer (SECURITY R-1).

## Acceptance criteria
- [ ] A tool the owner runs on their own machine, with no database, takes two export files and confirms that the later one continues the earlier one's chain, from the public spec in `packages/ledger/chain/`.
- [ ] The export page can hash a chosen file in the browser and say whether a receipt describes it.
- [ ] Both fail, with a plain reason, on a changed, cut or reordered file.
