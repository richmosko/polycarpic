---
id: POLY-223
title: Combine posted entries
status: todo
milestone: POLY-M2
parent: null
blocked_by: [POLY-222]
assignee: null
labels: [ledger, import]
priority: P2
pr: null
created: 2026-12-14
updated: 2026-12-14
---

A manager combines two or more entries already posted from bank transactions into one entry holding all their bank transactions. Nothing returns to For review; no bank line's amount, account or memo changes; the combined entry balances. Split out of POLY-222 by the Principal on 2026-12-14 ("two loops"): split ships first with no hash-chain change, and combine carries the first chain version change by itself. Sources: `process/cairn/reviews/POLY-222/inventory.md` §3 and §7 (architect, about $95, unmeasured) and `seceng-preconditions.md` (P11 to P13, the chain version).

Needs a chained many-to-one link, so a new chain version: the verifier's known set, a v2 canonical form, the export fingerprint and backups all change, and v2 covers every new row from the cut-over on (P11). POLY-189 item 5 (the downgrade check) rides with it. POLY-71's manual match waits on it.

## Acceptance criteria

- [ ] A manager combines two or more posted imported entries of the same date into one entry holding all their bank transactions, in one step.
- [ ] Every original is reversed, every bank transaction is tied to exactly one live entry, and none is left on a reversed entry or returned to For review.
- [ ] No bank line's amount, account or memo changes; each account's reconciled balance is the same before and after.
- [ ] The combined entry's trail shows every entry it came from, and each original shows what replaced it.
- [ ] The new chain version covers every new row from the cut-over on; a chain mixing versions verifies; a row claiming the old version after the cut-over is refused.
- [ ] The verifier, the export fingerprint and a restore from backup are shown working on a chain that holds both versions.
- [ ] The screens are designed first (ux-designer), with phone-width and refusal states; seceng rules the chain change before the build.
