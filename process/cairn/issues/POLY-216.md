---
id: POLY-216
title: Hand entries on linked accounts
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-12
updated: 2026-12-12
---

The Principal's ruling of 2026-12-12: the POLY-211 refusal of hand entries on linked bank, card and brokerage accounts is too strict. Runs next, ahead of POLY-206. Tier: Full (architect, seceng, ux-designer).

Use cases, the Principal's:
1. Plug a discrepancy between downloaded holdings and the imported transactions.
2. Events the feed never shows, such as year-end bond premium or discount amortisation. The architect rules whether this is a hand entry here or a lot adjustment under POLY-67.
3. Years of history before the aggregator's window, on accounts that keep importing going forward.

## Acceptance criteria
- [ ] A manager posts a hand adjustment on a linked account against a named reconciliation-adjustments account; the entry carries its own marker and reads as an adjustment on Posted.
- [ ] A linked account takes one opening balance dated before its feed starts.
- [ ] The possible-duplicate warning returns for hand entries on linked accounts (design removed from DESIGN at 48e28fb1; restore from that commit's parent).
- [ ] Cash in Transit takes no free hand lines; a "resolve transfer" action clears a stuck or mispaired transfer and records why (the Principal, 2026-12-12).
- [ ] Opening Balance Equity and the realized-gain accounts stay closed to hand lines.
- [ ] The database refuses an unmarked, non-reversal entry (ruling Q1 of POLY-211, accepted for that loop only), with every existing writer shown to carry a marker.
- [ ] The screens are designed by ux-designer before the build.

## Comments

### @team-lead — 2026-12-12

Feature started. Branch: `feature/poly-216-hand-entries-linked-accounts`. The Principal's word, 2026-12-12: "POLY-216 next" (ahead of POLY-206).
