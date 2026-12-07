---
id: POLY-200
title: MFA lock follow-ups 1
status: backlog
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: [auth, security]
priority: P3
pr: null
created: 2026-12-07
updated: 2026-12-07
---

Follow-ups from POLY-166 (the per-entity MFA lock), grouped so that they cost one loop. Sources: `process/cairn/reviews/POLY-166/` (ruling.md with addenda 1 to 6, seceng-conditions.md A1 and L8, ruling-review.md, hot-path.md).

## Acceptance criteria

- [ ] Co-owners of a shared entity are told when a member's MFA is reset (seceng A1), and the notice covers the case where that member linked an import connection: the entity's imports stop without a message until the member enrols (ruling R9).
- [ ] The journal post's cost under the lock is measured again before any change to `app.has_role`: the 200-line post stood at 1.22 times its cost before the lock, against a limit of 1.25, with one round at 1.25 (`hot-path.md`). If it is over, the per-row policies that call `has_role` take the once-per-statement form `audit_event_select` uses (`app.role_entities`).
- [ ] The per-row lock check on a non-owner's own audit rows is measured when a screen first reads `audit_event` in bulk (Addendum 6, unmeasured).
- [ ] The roll-up map's locked state (no locked node, the count line) is built with the map, as drawn in DESIGN flow 5.11.
- [ ] Staging is read once for an account with a pending reset and no own Person (Addendum 4: accounts from before POLY-152 that never made a web request); the fix is in, this confirms none was stranded.

Open for the Principal, not work until decided: showing locked entities by name instead of a count, and opening the own Person during a pending reset. Each needs an accepted-risk entry (`process/DECISIONS.md`, 2026-12-07).
