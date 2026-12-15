---
id: POLY-227
title: Dashboard: hand entries in Recent activity
status: backlog
milestone: POLY-M2a
parent: null
blocked_by: []
assignee: null
labels: [dashboard, bug]
priority: P2
pr: null
created: 2026-12-15
updated: 2026-12-15
---

Found in the lead's browser walk of POLY-63 (2026-12-15). Recent activity leaves out a hand entry whose lines touch only hand-added accounts (reads-seam.md line 66, DESIGN §5.2). The dashboard lists the hand-added Store card owing $42.00 under Credit cards and Posted shows its purchase; Recent activity does not.

Tier: Standard (seceng as the one reviewer: the second criterion is a seat-rule test). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria
- [ ] Recent activity lists a posted entry when any of its lines touches an account the dashboard lists, hand-added accounts included.
- [ ] The seat rule is unchanged: an entry of an entity the caller holds no seat in never appears (tested red on a planted fault).
- [ ] DESIGN §5.2 and the reads seam state the widened rule.