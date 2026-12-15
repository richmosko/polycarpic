---
id: POLY-200
title: MFA lock follow-ups 1
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: [auth, security]
priority: P3
pr: null
created: 2026-12-07
updated: 2026-12-14
---

Follow-ups from POLY-166 (the per-entity MFA lock), grouped so that they cost one loop. Sources: `process/cairn/reviews/POLY-166/` (ruling.md with addenda 1 to 6, seceng-conditions.md A1 and L8, ruling-review.md, hot-path.md).

## Acceptance criteria

- [ ] Co-owners of a shared entity are told when a member's MFA is reset (seceng A1), and the notice covers the case where that member linked an import connection: the entity's imports stop without a message until the member enrols (ruling R9).
- [ ] The journal post's cost under the lock is measured again before any change to `app.has_role`: the 200-line post stood at 1.22 times its cost before the lock, against a limit of 1.25, with one round at 1.25 (`hot-path.md`). If it is over, the per-row policies that call `has_role` take the once-per-statement form `audit_event_select` uses (`app.role_entities`).
- [ ] The per-row lock check on a non-owner's own audit rows is measured when a screen first reads `audit_event` in bulk (Addendum 6, unmeasured).
- [ ] The roll-up map's locked state (no locked node, the count line) is built with the map, as drawn in DESIGN flow 5.11.
- [ ] Staging is read once for an account with a pending reset and no own Person (Addendum 4: accounts from before POLY-152 that never made a web request); the fix is in, this confirms none was stranded.

Settled by the Principal on 2026-12-08, no work: a reset member sees a count and no names, and a pending reset keeps the full hold (`process/DECISIONS.md`, 2026-12-08).

## Comments

### @team-lead — 2026-12-09

Second criterion, measured in POLY-185's loop (2026-12-09; `process/cairn/reviews/POLY-200/hot-path.md` @ 26109f3f, qa-engineer). The 200-line post under the lock against before it: 1.270 (three rounds) and 1.245 (five rounds); per round 1.216 to 1.282, four over 1.25 and four under; all eight rounds' middle 1.250. Verdict: at the limit within the spread, about 5 ms on a 20 ms post on the Mac Mini. POLY-110's triggers add nothing measurable (head against 0043: 0.991 and 1.006). No change was made to `app.has_role` or any policy. The criterion stays unticked: it is not over, and it has no headroom. The lead's recommendation, for the Principal at that loop's start: build the once-per-statement form (`app.role_entities`) for the per-row journal policies in the ledger follow-ups loop (POLY-189 with POLY-190, Full tier), with this record as the before-measurement.

### @team-lead — 2026-12-09

From the architect's POLY-194 delta review (2026-12-09): the connections page now runs `custodialSummary`, which computes balances, on every load only to get custodial account names. A names-only read would be cheaper; the cost is unmeasured. Measure it with this issue's harness.
