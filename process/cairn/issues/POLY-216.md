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

### @team-lead — 2026-12-12

Lead picks on design-open-points.md @ 43317f4a (each once; the architect may object with a reason before ruling):
- D3 as drawn (Custodial Accounts card and the GL chart row; a break pre-fills the difference).
- D4 as drawn: reason required on adjustment and on resolve transfer, 1-500 characters (matches seceng P1.4; where it is stored is the architect's).
- D5 as drawn: cash sub-account only; holdings wait for lots (POLY-67).
- D9 as drawn: Correct entry, reason required again.
- D10 as drawn, with N for "stuck" left to the architect.
- D13 as drawn; advisory, never a control (seceng P5.1).
- D14 as drawn: coined label with the industry term in the subtitle.
NOT decided, going to the Principal one at a time: D1 (expense 7980 or equity), D2 (own dialog or free lines), D7 and D8 (opening balance before a first import; pre-feed history), D11 (what Resolve transfer does, after the architect's sizing), D12 (step-up).
D6 (which date "feed start" is) is the architect's to rule against seceng P2.1.

### @team-lead — 2026-12-12

Lead pick on architect-points.md @ d176eb7b, A1: the D3 pre-fill of the difference is dropped this loop (no provider balance is stored; storing one is an import change). The manager types the amount. This revises my D3 pick at aea1947b; the two entry points stand. Follow-up for the stored provider balance to be filed at close.
NOT decided, the Principal's: D1, D2 (now with the architect's variant: fixed two lines, offset 3200 or any hand-entry account), D7, D8, D11, D12, A2.

### @team-lead — 2026-12-12

Lead pick on ruling.md @ e4a78198, §8 O1: as recommended, no stored possible-duplicate badge and no Dismiss this loop; `#dup-on-posted` and `#dup-popover` are not built.
NOT decided, the Principal's: O2 (Match to that entry), with D1, D2, D7, D8, D11, D12 and A2 as before.

### @team-lead — 2026-12-12

Principal's picks, 2026-12-12:
- Resolve transfer leaves this loop and goes to POLY-71 (transfer matching). The lead brings a proposal for moving POLY-71 earlier; the milestone move goes through architect and product-manager.
- Ruling O2, "Match to that entry" for an import that arrives after a hand adjustment: not built here, queued on POLY-71. This loop builds only "Match to that transaction instead" (the import is already present) and the advisory duplicate check.
Still open with the Principal: the adjustment form (two-line dialog or free lines), D1, A2, D12, D7/D8.

### @team-lead — 2026-12-12

Principal's picks, 2026-12-12:
- Adjustment form: the two-line dialog (the architect's revised A). One line on the linked account; the other defaults to Reconciliation adjustments or is any account that takes hand entries (D2 settled).
- Correcting a posted imported entry is POLY-219, to run as the next loop after this one. Not in this loop.
Still open with the Principal: D1, A2, D12, D7/D8.

### @team-lead — 2026-12-12

Principal's pick, 2026-12-12: D1, Reconciliation adjustments is an equity account, 3200 (the architect's recommendation, as the ruling is written).
Still open with the Principal: A2, D12, D7/D8.

### @team-lead — 2026-12-12

Principal's pick, 2026-12-12: A2, an import dated on or before a linked account's opening balance is refused at posting (ruling R8, as written). The way out is Correct entry on the opening with an earlier date.
The system-account re-parent question put to the Principal earlier today is withdrawn: no login role can change an account's parent (0050:138; seceng-conditions.md §12 @ 17dd0e3a).
Still open with the Principal: D12, D7/D8.

### @team-lead — 2026-12-12

Principal's pick, 2026-12-12: D12, no step-up on a balance adjustment or its correction (as ruled, R14).
Still open with the Principal: D7/D8.

### @team-lead — 2026-12-12

Principal's pick, 2026-12-12: D7 and D8 as drawn. On a linked account the opening balance is not offered until the first import (`no_imports`); one opening balance, then imports; itemised history from before the feed comes by file upload (POLY-77), not by hand entries.
No point is open with the Principal. Every `[P:…]` row of the ruling stands as written.

### @team-lead — 2026-12-12

Principal's pick, 2026-12-12: rule F2 (architect-points.md §5 @ b3aca92e). An adjustment on a linked account is refused when the account has no imported transaction or when it is dated before the feed start; the ruling is re-issued whole to carry it.
Open with the Principal: whether a custodial account that has never had a feed takes any hand entry (it takes none as built).

### @team-lead — 2026-12-12

Principal's decision, 2026-12-12: POLY-216 ships with F2 as picked. Hand entries on custodial accounts with no feed, the feed start picked at linking, and hand entries after a feed ends are their own loop, filed today, to run straight after this one and ahead of POLY-219.
