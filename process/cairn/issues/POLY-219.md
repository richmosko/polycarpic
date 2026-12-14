---
id: POLY-219
title: Correct imported entries
status: done
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: [ledger, import]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/226
created: 2026-12-12
updated: 2026-12-13
---

A manager corrects an entry that was posted from an imported bank transaction: change its category, split it across accounts, or fix its description. Today a correction works only on hand-made entries; an imported entry can be changed only by posting a second, separate reclassification entry. Raised by the Principal, 2026-12-12, as a gap that matters for everyday use. Design sketch: `process/cairn/reviews/POLY-216/architect-points.md` §4 @ 170e8e9f (not a ruling).

## Acceptance criteria

- [x] A manager corrects a posted imported entry: the original is reversed and a replacement is posted, in one step, and the replacement stays tied to the same bank transaction. — tests/db/correct-import.test.ts: reverses E and posts R marked import, replacing E, dated as E, with the new category; the draft moves to R and the row stays posted
- [x] The line on the linked account (amount, date, account) cannot change in a correction; only the manager's lines, memo and description can. — tests/db/correct-import.test.ts: a body carrying bank amount, account, memo and date fields (cast) changes nothing: R's bank lines equal E's byte for byte, in E's order
- [x] The simplest case is one action: change the category of a posted imported transaction. — apps/web/tests/e2e/correct-imported.spec.ts: D1: Change category posts a correction marked import, replacing E, E reversed; the row takes the new Journal ID and E's is gone
- [x] A split works: one imported amount across two or more accounts. — tests/db/correct-import-routes.test.ts: one imported amount across three accounts: R holds E's bank line, then the three manager lines in request order with their memos; R's description is the body's
- [x] The replacement passes every import check the original passed; the bank transaction stays posted and is never offered for review again. — tests/db/correct-import-routes.test.ts: the chain verifies ok over E, V and R; the bank rows stay posted on a live entry; a re-import of the same bank line is refused by the de-dupe key
- [x] A viewer cannot correct; a correction of a corrected or reversed entry is refused. — tests/db/correct-import-routes.test.ts: a viewer is 403 forbidden, on an import entry and on a hand entry alike (the role before the kind); a reversal, a hand entry and E itself after correction: not_correctable, not_correctable, already_corrected
- [x] The corrected entry shows that it was corrected, by whom and when, and links to the original. — tests/db/correct-import-reads.test.ts: carries R's entryId and Journal ID, corrected true, the trail with E as the original and its reversal; E's number is on no row; postedBy is the corrector
- [x] The correction screen is designed first (ux-designer), with phone-width and refusal states. — no test; record: `docs/DESIGN/styled-screens/correct-imported.html` drawn before the build, and `process/cairn/reviews/POLY-219/design-check.md` (final at a9f73868, every state at 1440 and 390)
- [x] seceng reviews the three guard changes this needs: a posted draft re-pointed to its own entry's replacement; "replaced only once reversed" widened to imported entries; and no draft left linked to a reversed entry. — no test; record: `process/cairn/reviews/POLY-219/seceng-conditions.md` and `security-build-review.md` (pass at 73be4310, delta pass at a873b387)

## Comments

### @team-lead — 2026-12-12

Principal, 2026-12-12: this runs as the next loop after POLY-216.

### @team-lead — 2026-12-12

Principal, 2026-12-12: POLY-220 (custodial accounts without a feed) runs first; this issue follows it.

### @team-lead — 2026-12-13

Feature started. Branch: `feature/poly-219-correct-imported-entries`.

### @team-lead — 2026-12-13

Criterion 9 reworded after the inventory (2aaf6ae5 §3) and seceng's preconditions (b5b50e3e §0): three guard changes, not two. The marker rule (S1) already covers imports; the gap is "replaced only once reversed" (R1). The third is new: no draft may stay linked to a reversed entry.
Not decided: who moves the drafts (seceng X5), with the Principal. The inventory's five product points (§7) go to the Principal with the drawn screen.

### @team-lead — 2026-12-13

The Principal's decision, 2026-12-14, on seceng's P1 (seceng-preconditions.md @ b5b50e3e, X5): the stronger option. The database moves every draft of the corrected entry to its replacement by itself; the app never issues that UPDATE, and the D14 exception admits only that definer under X1 to X3.
Not decided: the inventory's five product points (§7), which go to the Principal with the drawn screen.

### @team-lead — 2026-12-13

The Principal's decisions, 2026-12-14, on the screen at 585a1725 (`docs/DESIGN/styled-screens/correct-imported.html`), the inventory's §7 @ 8fc64097 and `design-open-points.md` @ 585a1725. All as drawn and recommended:
- Q1: a correction on an entry whose bank account is inactive is refused, with "reactivate the account to correct it". No exemption for the bank line.
- Q2: the description is pre-filled from the original and editable.
- Q3: a correction offers no "make a rule for this payee".
- Q4: a grouped entry is corrected whole, never ungrouped.
- Q5: a viewer sees the correction trail with the actor hidden.
- D1: the one-action category change on Posted ships (pencil on the Category cell, confirm in place), on the same route as the dialog.
- D2: "Change category", "reversal" and "corrected entry", each glossed once with reclassification, reversing entry and correcting entry.
- D3: the entry's text field is labelled "Description". The review dialog's "Memo" is renamed in this loop only if the build touches that dialog; otherwise a follow-up.
- D12: the hand Correct entry dialog gets the same (i) popover and trimmed text in this loop's frontend build.
The Principal's own changes, already drawn: the "Corrects JE-n" note and the bank line's "Why can't I change it?" each open from an (i) popover (2015b55b, 585a1725).
Not decided: D5, D7 and D9 (the architect's, in the ruling); D6, D8, D10 and D11 stand as the designer's recommendations unless the ruling says otherwise.

### @team-lead — 2026-12-13

Staging read for X4 (ruling.md §9), run by the lead over SSH with the Principal's go-ahead, 2026-12-14 about 03:50Z, read-only (`default_transaction_read_only=on`, container `polycarpic-staging-postgres-1`; the ruling's command names the prod project, which is not the staging form):
- drafts linked to a reversed entry: 0
- drafts with an entry at all: 0
- journal entries: 0
- migrations applied: 56
The count is 0 because staging holds no journal entry, so it shows no live gap and proves nothing about a populated ledger; the tests carry that.

### @team-lead — 2026-12-13

The Principal's decision, 2026-12-14: Q1 is withdrawn and the closed-bank-account refusal is removed. Q1 was decided on a premise the architect has since found false: a bank account's ledger account cannot be made inactive by any path at da98e471 (`ledger_account_lifecycle` L1, 0052:371; no state column on `custodial_account`; unlink and feeds never write `ledger_account`).
Removed from this loop: the `bank_account_closed` code, `correctable: 'closed'`, the states `#popover-closed` and `#refused-closed`, and their copy. If such a line were ever posted, `journal_line_postable` (0054:231) refuses it and the route answers 409 `import_check`.
The architect writes this as Addendum 2, the ruling's last. A later issue that adds closing a bank account designs its own state.
Not changed: Q2 to Q5, D1 to D3, D12.

### @team-lead — 2026-12-13

The Principal's walk of the seeded app at 0908c3ed, 2026-12-14, found three faults on the one-action category change; all three are fixed in this loop to ux-designer's spec @ d941b72b:
1. The picker and confirm stay in view (open above the cell when there is no room below).
2. The corrected toast gets a close control and an 8 s timeout that pauses on hover or focus.
3. Outside click and Escape dismiss the picker and the confirm; SC7's 600 ms guard covers outside clicks too.
Lead's call, under the Principal's eye: the toast rule applies to every toast in the app, because `JournalToast` is one shared component and has the fault everywhere it is used. The 8 s and the pause are the designer's choice; the Principal may change them.
Not decided: the Principal's fourth point, correcting a mismatched transfer (out of this loop; options put to the Principal); F7 and F8 of the design check.

### @team-lead — 2026-12-13

Principal, 2026-12-14, after a second walk at a873b387: the second change on a corrected row works. Decided: POLY-222 (Regroup posted entries: split first, then combine) filed in POLY-M2, and a wrong-match criterion added to POLY-71 pointing at it. The transfer popover stays in this build (unreachable until POLY-71; the Principal keeps built screens a planned issue will reach). Design check F7 and F8 were fixed in this loop (a873b387); the other five may-ship points go to POLY-218.

### @team-lead — 2026-12-13

PR opened: https://github.com/richmosko/polycarpic/pull/226. Awaiting Validate.

### @team-lead — 2026-12-13

Validate passed (qa: validate green at a21a930f, gate-run.md @ 5b2ccf3b; CI run 49233977233 green on bff3b518); merging via PR #226. Closing.
