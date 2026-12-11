---
id: POLY-211
title: Manual journal entry
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: [POLY-210]
assignee: null
labels: []
priority: P1
pr: null
created: 2026-12-10
updated: 2026-12-11
---

A manager posts a journal entry by hand on any account that takes postings, so an account with no feed carries a balance: a boat, a loan, cash on hand, a payable. Runs as its own loop straight after POLY-210 and ahead of POLY-63 (Principal, 2026-12-10). Tier proposed: Full (architect, seceng): it is a new write route onto the journal. Design first. Source: POLY-210's inventory §4 (`postEntry` and `correctEntry` exist in `packages/ledger/src/index.ts` with every database guard; no route and no screen call them).

## Acceptance criteria

- [ ] A manager posts a balanced entry of 2 to 50 lines on accounts that take postings; a viewer and a non-member are refused, and each refusal test asserts the code and the message.
- [ ] An opening balance is entered in one step and posts against Opening Balance Equity.
- [ ] A posted entry can be corrected: a reversal and a new entry, never an edit (`correctEntry`).
- [ ] The entry records who posted it, and the import gates that need a raw row are restated for an entry that has none (the ruling lists which hold and which do not apply).
- [ ] An inactive account and an account the postable rule refuses take no hand-posted line; a reversal is exempt as it is for import.
- [ ] The architect's ruling states how a year's income and expenses reach equity (computed on read, or posted closing entries) and brings the question to the Principal if it needs a decision (raised by the Principal on POLY-210, 2026-12-10).
- [ ] The screens are designed by ux-designer before the build.

## Comments

### @team-lead — 2026-12-11

Feature started. Branch: `feature/poly-211-manual-journal-entry`. Tier: Full (architect, seceng; ux-designer first). The Principal authorized the loop to run to completion and merge (2026-12-11). Estimate: about $115 (sub-issues $103, the lead's share about $12 to $25) and one working session; POLY-210 cost about $113 and POLY-110 $159. Order: architect's inventory and ux-designer's screens first, the ruling after the design's open points are settled, seceng's conditions against the pushed ruling sha, then qa's seam and reds before any builder push.
Not decided at the start: how a year's income and expenses reach equity (criterion 6; the Principal raised it on POLY-210 and has not ruled), and whether the loop needs a migration for "who posted".

### @ux-designer — 2026-12-11

Screens drawn: `docs/DESIGN/styled-screens/journal-entry.html` (39 states, desktop and 390px), spec § Journal entries by hand, flow 5.22. Open points for the architect's ruling; each outcome that is undecided is drawn both ways, and the losing states are removed after the ruling:
1. **Bank, brokerage and card accounts on a manual line.** Drawn as not listed (today's `postableAccounts` excludes custodial; POLY-210 K11 left it open: double counting against the feed). If admitted, the duplicate warning of § Transactions workflow applies and the picker note changes.
2. **Opening balance route.** 3100 Opening Balance Equity is not postable by hand, so Set opening balance needs its own entry path (system entry, actor recorded). Which accounts take one (drawn: asset and liability only, not custodial, not inactive)?
3. **One opening balance per account?** Drawn both: `#menu-opening-taken` (menu reason naming the existing entry) and `#opening-refused` (race). May an account that already has entries take one, and must As of precede them?
4. **Dates.** May an entry be dated after today (`#refused-date` only if refused)? Any earliest date or closed period?
5. **Refusal codes.** One code per row of the spec's refusal table: inactive account, not postable by hand, no longer a manager, entity unavailable (a locked entity must answer as one never held), too many requests, line count or balance, already corrected or reversed (Correct entry). Name each so the texts map 1:1.
6. **Picker data.** Each postable account needs its class (the per-line sentence says "what you owe … goes down"), and a search must find excluded accounts with a reason (inactive, kept by the books, custodial) for the "why not listed" texts. From the chart read, or a field on `postableAccounts`?
7. **Correction.** Drawn: the reversal takes the original's date; the corrected entry's date, description and lines are editable; both post or neither. Confirm. Is Correct entry on an imported entry in scope (its bank line stays locked)? A reverse-only action is not drawn.
8. **Limits.** Description required: max length and character rule (refuse, never truncate); line memo the same; 2 to 50 lines; amounts above $0.00 in cents.
9. **Who posted it.** The popover, Journal entries' Actor and the register name the poster of a manual entry, an opening balance and each correction entry: does this need the "posted by" column (the loop's open migration question)?
