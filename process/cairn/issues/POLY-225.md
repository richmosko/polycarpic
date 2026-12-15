---
id: POLY-225
title: Header search
status: backlog
milestone: POLY-M2a
parent: null
blocked_by: []
assignee: null
labels: [search, dashboard]
priority: P2
pr: null
created: 2026-12-15
updated: 2026-12-15
---

Split from POLY-63 on 2026-12-15 (the lead's decision under the POLY-M2 grant). Search from the header across accounts and transactions of the entities the caller can see.

Needs before the build: the screens designed first (ux-designer); a full-text migration; the architect's ruling on what a viewer sees. ARCH places search at POLY-M3. Source: process/cairn/reviews/POLY-63/inventory.md §2.

## Acceptance criteria
- [ ] A member finds an account or a posted transaction by text from the header, in the entities they hold a seat in and no other.
- [ ] A viewer sees only what the ruling allows; the refusal cases are tested red on a planted fault.
- [ ] The screens are designed first, with phone width and the empty and no-result states.