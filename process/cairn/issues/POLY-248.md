---
id: POLY-248
title: Export memory at full size
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: null
labels: [ledger, infra]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

From POLY-189 (POLY-110 follow-ups 1 and 2), filed on its own by the Principal's cut list, 2026-12-17. Wanted before production. The earlier harness is untracked, in the main checkout at `temp/poly-110-measure/`; keep it until this is built.

## Acceptance criteria
- [ ] One export at the 64 MiB cap is measured in the built web image under its container limit (384m on staging), one 500-row batch included.
- [ ] If less than 64 MiB of memory is left, the byte cap is lowered or the limit raised.
- [ ] A wait for a database connection counts against the export's 120 s timer, so a stuck export frees its slot.
