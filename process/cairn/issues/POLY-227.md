---
id: POLY-227
title: Dashboard: hand entries in Recent activity
status: done
milestone: POLY-M2a
parent: null
blocked_by: []
assignee: null
labels: [dashboard, bug]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/241
created: 2026-12-15
updated: 2026-12-15
---

Found in the lead's browser walk of POLY-63 (2026-12-15). Recent activity leaves out a hand entry whose lines touch only hand-added accounts (reads-seam.md line 66, DESIGN §5.2). The dashboard lists the hand-added Store card owing $42.00 under Credit cards and Posted shows its purchase; Recent activity does not.

Tier: Standard (seceng as the one reviewer: the second criterion is a seat-rule test). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria
- [x] Recent activity lists a posted entry when any of its lines touches an account the dashboard lists, hand-added accounts included.
- [x] The seat rule is unchanged: an entry of an entity the caller holds no seat in never appears (tested red on a planted fault).
- [x] DESIGN §5.2 and the reads seam state the widened rule. — docs/DESIGN/index.html §5.2 (0.52.1, ae9213ac); process/cairn/reviews/POLY-63/reads-seam.md (a8a44f36); read by the lead

## Comments

### @team-lead — 2026-12-15

Feature started. Branch: `feature/poly-227-recent-activity-hand-entries`. Tier: Standard, seceng as the one reviewer.

Lead's plan (stands in for the ruling):
- The Recent activity read (`recentActivity`, ledger `recentHandEntries`) keeps a hand entry when any of its lines is on an account the dashboard lists. "Listed" is taken from the dashboard's own account reads in `packages/ledger/src/dashboard.ts` (one shared predicate, never a second copy of the rule), so hand-added listed accounts count beside custodial ones.
- A listed hand-added line takes the role a custodial line has today for `amount`, `categories` and `total`: one listed line gives the signed amount, two or more give null and the unsigned total. The builder confirms this against the tree in one note before building; a point it does not cover comes to the lead.
- Seat rule untouched: the read stays inside the caller's entity seat. qa shows the cross-entity test red on a planted fault.
- No migration expected. If the fix needs one, or touches a grant or policy, stop and tell the lead (the tier would rise).
- Docs: DESIGN §5.2 (ux-designer) and `process/cairn/reviews/POLY-63/reads-seam.md` line 66 (backend-lead) state the widened rule.

### @team-lead — 2026-12-15

Lead's decision on the builder's predicate note (2026-12-15), replacing the plan's first two bullets where they differ:
- Kept when any line is on a custodial account OR on an account the dashboard lists (accountGroups ∪ liabilityAccounts in `packages/ledger/src/dashboard.ts`, hand-added leaves under credit_cards included). Pure widening: an entry touching only a tax_authority custodial still shows. Passed over: strict "listed" (one rule, but it would drop entries shown today, a behaviour change outside a fix).
- One shared SQL fragment for "listed", used by the dashboard reads and by the Recent activity rule.
- `amount` and `total`: any counted line takes the custodial role. `categories` leave out the paths of counted lines (recentHandEntries returns their account ids; `entrySummaries` is untouched).

### @team-lead — 2026-12-15

PR opened: https://github.com/richmosko/polycarpic/pull/241. qa verdict pass @ dccc7c9e, seceng pass unconditional @ c27bf92a. Awaiting the PR's CI run.

### @team-lead — 2026-12-15

Validate passed (qa @ dccc7c9e, seceng unconditional @ c27bf92a, PR CI green on 1685a643); merging via PR #241. Closing. No browser walk by the lead: the page's markup is unchanged and the rows keep their shape; no e2e row was added (qa's note).
