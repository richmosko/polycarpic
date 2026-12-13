---
id: POLY-71
title: Transfer matching + Cash-in-Transit clearing
status: backlog
milestone: POLY-M3
parent: null
blocked_by: [POLY-191]
assignee: null
labels: []
priority: null
pr: null
created: 2026-09-27
updated: 2026-12-12
---

PRD §5 FR (reworded). Date-window matching lives at the import layer, never at posting. Same-date legs post as one multi-leg entry; different-date legs post through Cash in Transit (source-date: Dr CIT/Cr source; destination-date: Dr destination/Cr CIT). Unmatched legs stay open; items older than a configurable threshold (default 3 business days) surface on an exceptions report. Source: docs/PRD/index.html

## Acceptance criteria

- [ ] An unmatched leg is not posted to Cash in Transit without explicit approval.

## Comments

### @architect — 2026-11-08

Decomposition 2026-11-08: an unmatched leg stays a staged draft until matched or explicitly approved into Cash in Transit. The cross-entity booking choice is POLY-111.

### @team-lead — 2026-12-12

From POLY-216 (Principal, 2026-12-12), for this issue's scope:
- Resolve a stuck transfer by hand (designed in DESIGN § Entries on linked accounts, not built) moves here.
- Match a hand adjustment to an import that arrives later (POLY-216 ruling O2), so the manager does not reverse the adjustment by hand.
- The Principal's case: a card payment arrives as two imported transactions, one per feed, on different days; some pairs will need a manual match, not only a duplicate flag.
POLY-191 is done, so nothing blocks this issue. Moving it ahead of POLY-M3 is a proposal the lead owes the Principal.
