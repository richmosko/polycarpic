---
id: POLY-211
title: Manual journal entry
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-210]
assignee: null
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/222
created: 2026-12-10
updated: 2026-12-12
---

A manager posts a journal entry by hand on any account that takes postings, so an account with no feed carries a balance: a boat, a loan, cash on hand, a payable. Runs as its own loop straight after POLY-210 and ahead of POLY-63 (Principal, 2026-12-10). Tier proposed: Full (architect, seceng): it is a new write route onto the journal. Design first. Source: POLY-210's inventory §4 (`postEntry` and `correctEntry` exist in `packages/ledger/src/index.ts` with every database guard; no route and no screen call them).

## Acceptance criteria

- [x] A manager posts a balanced entry of 2 to 50 lines on accounts that take postings; a viewer and a non-member are refused, and each refusal test asserts the code and the message. (proved: tests/db/manual-entry-routes.test.ts (thin slice, bounds, 403/404 code and text), journal-entry.spec.ts (post); a08a4dea)
- [x] An opening balance is entered in one step and posts against Opening Balance Equity. (proved: manual-entry-routes.test.ts opening rows, manual-entry-guards.test.ts O1 and O2, journal-entry.spec.ts opening rows; 687242a7)
- [x] A posted entry can be corrected: a reversal and a new entry, never an edit (`correctEntry`). (proved: manual-entry-routes.test.ts (correct, race, not_correctable), manual-entry-guards.test.ts (R1, S1); a08a4dea)
- [x] The entry records who posted it, and the import gates that need a raw row are restated for an entry that has none (the ruling lists which hold and which do not apply). (proved: manual-entry-routes.test.ts (actor, step 5 gates), manual-entry-reads.test.ts (postedBy); a08a4dea)
- [x] An inactive account and an account the postable rule refuses take no hand-posted line; a reversal is exempt as it is for import. (proved: manual-entry-guards.test.ts (L3, M1, inactive), manual-entry-disabled.test.ts (each guard alone), L1 rows for the reversal exemption; a08a4dea)
- [x] The architect's ruling states how a year's income and expenses reach equity (computed on read, or posted closing entries) and brings the question to the Principal if it needs a decision (raised by the Principal on POLY-210, 2026-12-10). (proved: ruling.md §9 rules computed on read, as recorded in DECISIONS 2026-12-10 "Income and expenses reach equity on read; no closing entries are posted", put to the Principal that day with no objection; ARCH §3.2 "Income and expense reach equity on read" states it; hand entries change nothing in it.)
- [x] The screens are designed by ux-designer before the build. — proved: docs/DESIGN/styled-screens/journal-entry.html and design-system-spec.md § Journal entries by hand, DESIGN 0.45.0, drawn at dbc3bd4d and folded with the ruling at 0da41f06, before the build; the design check of the built screens passes @ 31d029af.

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

### @ux-designer — 2026-12-11

Answers to inventory §9 (`reviews/POLY-211/inventory.md`). Spec § Journal entries by hand carries each; the screens are in `journal-entry.html`.
1. **Seen and corrected on Posted.** Posted lists every entry a person posted: a hand entry (`pen-line` "Manual entry") and an opening balance (`flag` "Opening balance") are rows. A correction rolls into one Corrected row whose popover shows the corrected legs, then the original struck and then the reversal (`#corrected-popover`). This loop needs no Journal entries list. Posted's read must take entries with no raw row.
2. **Picker:** the app predicate. It leaves out custodial accounts, Cash in Transit, 4100/4200, Opening Balance Equity, 7990, inactive accounts and anything under 1200/1300 (lots). Suspense is listed. Asset, liability, equity, income and expense are all listed, so `PostableAccount.class` needs liability and equity. Open: if bank accounts are offered, the list gains a group, its note changes and the duplicate warning returns.
3. **The duplicate warning and Match to that entry are out of this loop.** The spec says a hand entry runs neither.
4. **Opening balance:** account, As of and Balance, with the two lines shown read-only. It starts from the chart's account menu and from the Add account toast, never from New entry. An asset is debited, a liability credited. It is offered on asset and liability accounts only. Open: one opening balance per account (drawn both ways).
5. **Correct entry** is offered on a hand entry, an opening balance and a corrected entry. Open: imported entries.
6. **No reverse-only action.** The way to remove a mistaken entry is to correct it. (Note for the Principal: the industry term for reverse-only is "Void" in QuickBooks and "Reverse" in Xero, if one is wanted later.)
7. **Texts:** the reversal's description is "Reversal of JE-000232". The spec's refusal table gives one exact text per case, including entry not visible (404) and no Opening Balance Equity. Codes are the ruling's to name.
8. **Amounts:** Debit and Credit columns, unsigned, dollars and cents (more decimals are refused with the existing text), USD only, no currency control.
9. **Bounds:** 2 to 50 lines (the text at 50 is drawn). The description is required, up to 500 characters; a line memo is optional, up to 500. Text over the limit is refused, never cut. Open: dates after today (`#refused-date` drawn if refused). No earliest date.
10. **Who posted:** the Posted by column and the popover give the name to a manager or owner, "A manager" to a viewer, and "A former member" for someone who left.
11. **"Retained earnings" as a user equity account:** open. My recommendation is to refuse it at Name with "The balance sheet works out Retained earnings on its own. Choose another name." (Net income the same).

### @team-lead — 2026-12-11

State of the plan stage (2026-12-11). Ruling d62b25cc with Addendum 1 at fe853229; seceng's twelve conditions (76ca385d) are met by the ruling at fe853229 (seceng, f1d36193); design at 0da41f06 (44 states). qa, backend and frontend are spawned against f1d36193; qa's seam is the first commit and no builder pushes a row before qa's red sha for it.
With the Principal, not decided (the build proceeds on each recommendation and each is reversible before the merge): (1) year-end on read, an explicit yes to the entry of 2026-12-10; (2) the screens; (3) ruling Q1, the unmarked-entry gap: accept for this loop with SC11's guard, the database form filed on POLY-189; (4) ruling Q3, future-dated entries refused; (5) ruling Q5, a request key so a retry never posts twice (architect: not this loop; seceng: without it a late commit, a back-dated entry below Posted's first 100 rows or a failed reload can leave a duplicate that has no clean removal); (6) seceng's product point: a linked bank or card account cannot take an opening balance. Ruling Q2 and Q4 go to POLY-206 on the architect's recommendation, the lead's call.

### @team-lead — 2026-12-11

The Principal's notes on the screens (2026-12-11), verbatim in substance:
1. `#balanced` / the New entry dialog: the title should be "New Journal Entry", to set it apart from the one-sided transactions that are imported.
2. New entry: a badge showing whether the account selected on a line is a Debit (Dr) or Credit (Cr) account. The Principal's words were "nominal Debit (Dr) or Credit (Cr) account type"; the industry term for this is "normal balance" ("nominal accounts" means income and expense accounts), which the lead tells the Principal.
3. `#opening`: show the account's type the same way, and show the opening balance itself as Dr or Cr.
4. "Any badges for Contra Accounts? And how are we handling these? Toggle box at Account creation?"
5. The same badges on corrected entries.
6. A badge for inactive accounts?

For ux-designer: redraw 1, 2, 3, 5, 6 and update the spec. Apply DESIGN's casing rule to the title and give the exact string; say whether the Transactions button, "Correct entry" and the Posted row labels should follow so the term is used one way. Use the standard term with a plain gloss. Draw nothing for contra accounts yet; say what the per-line sentences ("What you own on X goes up") would say, wrongly, for a contra account such as accumulated depreciation. Keep the sentences unless a badge makes one redundant, and say which you chose and why. An inactive badge goes wherever an inactive account can still appear (an original line in a correction, the popovers, the picker's "why not listed" search). Report the changed texts and states with the sha.

For the architect, facts from the tree as a note "Lead's question 1" appended to the ruling file, no ruling change yet: (a) where an account's normal balance comes from today (a column, or derived from class) and whether the DTOs the pages get carry it; (b) whether any contra concept exists in the schema, the chart templates or Add account, what normal balance the system assumes for an account such as accumulated depreciation under Assets or draws under Equity, and where that assumption is used (the opening balance's sign by class, the per-line sentences, any report); (c) what a contra flag would cost (schema, the 0051/0052 guards, Add account, the opening-balance sign rule) and whether it is this loop, POLY-212 or its own issue, with a recommendation; (d) which path a manager has today to give an asset account a credit balance.

### @ux-designer — 2026-12-11

The Principal's notes, the design answer (screens and spec in the same commit).
**Changed texts.** Everything below is sentence case, the rule across the product.
- Dialog title "New journal entry".
- The Transactions button reads "New journal entry", and the chart menu item "New journal entry on this account".
- The Posted source line and the popover trail label read "Manual journal entry"; Correct entry's subtitle reads "Manual journal entry · Sep 14 · …".
- "Correct entry" keeps its name. It is the one action for every posted entry, imported ones included.
- The plain-words disclosure gains: "Each account carries its normal balance, Dr or Cr: the side that raises it. What you own and what you spend are Dr; what you owe, what you earn and the owners' stake are Cr."
- The normal-balance badge reads "Dr" or "Cr", with the title "Normal balance: debit. A debit raises it." (credit likewise).
- Set opening balance gains a live line: "Opening balance $45,000.00 Dr, a debit balance, as an asset has." (for a liability: "…Cr, a credit balance, as a liability has.").
**Badges.** The normal-balance badge sits on each line's chosen account, on each picker option, in Set opening balance's subtitle, on Correct opening balance's fixed account, and on every line of Correct entry (it is the same dialog). It is not on popover legs, which already carry the leg's DR or CR. The Inactive badge (the chart's) appears on an original's line in Correct entry (`#correct-inactive`), on a popover leg (`#popover-inactive`), and in the picker's "why not listed" text (`#picker-inactive`).
**Sentences kept.** The badge says which side raises the account; the sentence says what this line does to it, in words. A household member checks the sentence, so the badge doesn't make it redundant.
**Contra accounts (nothing drawn).** The class decides both the badge and the sentence. For a contra asset such as accumulated depreciation under Assets:
- the badge would read Dr, wrongly, since its normal balance is Cr;
- a credit line would say "What you own in Accumulated depreciation goes down by $X", which is true of net worth but reads as if the account shrinks while its own balance grows;
- a debit would say "goes up", while the account's own balance falls;
- Set opening balance would debit it, the wrong sign.
Draws under Equity: the badge says Cr (it should be Dr), the sentence reads "goes down" for a debit (true of the stake), and no opening balance is offered on equity.
So the sentences stay true of net worth, while the badge and the opening-balance sign are wrong. A contra flag would need to drive both. The sentence would then name the account's own balance, for example "Accumulated depreciation goes up by $X, lowering what you own".

### @team-lead — 2026-12-11

The Principal, 2026-12-11, on contra accounts: "agree with 1. and 2." to the lead's two-part recommendation. (1) This loop reads the Dr/Cr badge and the opening balance's sign from the stored `normal_side` (ruling Addendum 2, d8747ede). (2) Contra accounts are their own issue, POLY-215, to run before POLY-206. The other questions with the Principal (year-end on read, ruling Q1, Q3, Q5, the linked-account opening balance) are not decided by this answer.

### @team-lead — 2026-12-11

The Principal's refinements to the redrawn screens (2026-12-11, on design e8925d25):
1. "Inactive is a big badge... and I just noticed that the text description states Inactive anyway below. So we can remove the inline badge."
2. "The Dr / Cr badges may be better served in the same text line too. Something like: (Cr) Balance: What you owe on Car loan goes down by $407.50."

For ux-designer: (1) remove the inline Inactive badge wherever a text below it already says the account is inactive; say what each of `#picker-inactive`, `#correct-inactive` and `#popover-inactive` shows afterwards, and where no text says it (the popover leg), propose the lightest form and say so. (2) Move the normal balance out of the badge into the per-line sentence, in the Principal's form or a better one that keeps its sense: the account's normal balance first, then what this line does. Give the exact string pattern for a debit-normal and a credit-normal account, going up and going down, and say how the picker options, Set opening balance (the live "Opening balance $45,000.00 Dr" line) and Correct entry follow. Keep the one-line gloss of "normal balance". The data fields (`normalSide`, `inactive`) do not change. Report every changed text and state with the sha; the pages are built, so list the changes for frontend-lead and qa-engineer.

### @ux-designer — 2026-12-11

I compared the built screens at 687242a7 (frontend-211's shots, 390 and 1280 wide, light and dark) with the design at db0c8505. **Verdict: not yet. Five must-fix, all phone layout or one text.**

These texts match the spec: the title, the button and menu item, "Manual journal entry", every "Normal balance Dr · …" sentence, the picker's Dr/Cr, the no-answer and not_postable notes, the footer hints, the Correct entry note and subtitle, the opening live line, the reason for #menu-opening-taken, and the trail labels. Desktop matches the drawings.

1. **Must fix: phone fold.** In 05, lines 1 and 2 have an account and an amount and focus is on line 3, but both stay open. A line folds when focus leaves it (spec § Phone). A pre-filled correction folds (09), so the trigger is the blur. If the shot script fills fields without blurring them, show it with a real blur.
2. **Must fix: the folded row overlaps.** "4250Consulting income" (09, 10): the number runs into the name. The number and the name need the 8px gap the open combo has.
3. **Must fix: the opening dialogs' lines on phone.** "This posts one entry" and "The corrected opening balance" cut the path to "Equity › …" and "Liabilities…" (23, 41), so the reader can't tell which account each line is. The drawing stacks each line on phone: Line n and the amount, then DR/CR and the full path under them.
4. **Must fix: Correct opening balance on phone overflows.** In 41 and 42 the dialog runs past the screen, the footer (Post correction) is off-screen, and the Posted row behind shows through the note. The header and footer stay fixed and the body scrolls, as New journal entry does at 390.
5. **Must fix: the picker's search placeholder** reads "Search by name". The drawing and spec read "Search by name or number".
6. May ship: Dr/Cr in the sentence and the picker shows the browser's dotted `abbr` underline in body type. The spec says mono with no underline; the picker tag is plain text with a title.
7. May ship: the opening Balance field is left-aligned in body type. Other amounts are right-aligned mono. The pre-fill reads "13,000.00" with a comma while typing gives "13000.00"; that is fine if the page strips the comma before posting.
8. May ship: the opening dialogs' info note has no gap after the icon and is set at body size. The drawing is 13px with an 8px gap, as the other notes.
9. May ship: on phone, "Post opening balance" wraps to three lines (23). It is one line in the drawing; the footer buttons can share the width.
10. May ship: the liability opening lists the Opening Balance Equity line first (23). The drawing lists the account first.
11. May ship: on Posted at phone width, the Corrected badge sits on a line of its own, indented under the payee (07, 43). The drawing puts it after the payee text.
12. May ship: the corrected entry's popover at phone width (12) runs past the screen bottom, and Correct entry is half cut. The opening popover (40) fits. Check that the popover scrolls within the screen.

**Not captured.** Before I pass, I need #correct-inactive and #popover-inactive at 390 (new markup the Principal asked for), and a long entry of 15 or more lines at 390 after fix 1, to see the fold answer for 50 lines. #picker-inactive is text only: a unit-test assertion of its sentence is enough.

### @ux-designer — 2026-12-11

Addendum to my design check of 687242a7:

13. **Must fix: the toast on Transactions has no styles.** In the desktop shots 06, 11 and 43, a bare `circle-check` icon fills the page from y≈420 down and the toast text is off-screen. At phone width (06, 11, 43) no toast shows at all, presumably for the same reason. The toast on the General Ledger page (25) renders as drawn: bottom right, 13px, View link. So the toast is unstyled on the Transactions route only, which suggests the stylesheet that page loads, not the toast markup. The Corrected badge on Posted (06, 11, 43, desktop and phone) also shows as bare bold text with no pill, which points to the same cause. Point 11 may be the same fault. The re-check covers every toast at both widths: 06 "Posted as JE-n · {description} ${amount}", 11 and 43 "Corrected JE-n: reversed by JE-n, replaced by JE-n", and 25, each with View.

### @ux-designer — 2026-12-11

Re-check of the built screens at bca706c4 (frontend-211's new shots, 390 and 1280):

- Fixed: 1 (lines fold on blur, 05; 16 lines at 390 fold to one row each, 52/53), 2, 3, 4, 5, 10, 11, 13 (the toast renders at both widths on Transactions, and the Corrected badge has its pill). 6 is fixed in the line sentence; the picker tag still shows the dotted underline at 390 (03), may ship.
- Open, may ship: 7, 8, 9 (the button still wraps to three lines at 390, 23), 12.
14. **Must fix: #correct-inactive (51, both widths).** Line 2's inactive account is not marked as an error. The spec has the combo `aria-invalid` with the destructive border, and "Inactive: it takes no new entries. Choose another account." as its `.cap-error` in place of the Normal balance sentence. Built, the sentence stays, the Inactive line sits under it in muted ink, and the combo looks normal, so the only signal is the disabled button's hint.
15. May ship: #popover-inactive (50) puts "(inactive)" in the amount column, before $75.00, and wraps the leaf to the next line, so it reads as if the amount were inactive. The drawing puts it straight after the leaf ("Consulting income (inactive)").

**Verdict:** pass once 14 is fixed; the may-ship items do not block. No new shots of the rest are needed; a shot of 51 at 390 after the fix is enough.

### @ux-designer — 2026-12-11

Design check of 7704d9da: **pass.** 14 is fixed: in #correct-inactive at 390, the combo has a red border and the red "Inactive: it takes no new entries. Choose another account." replaces the sentence. 15 is fixed: #popover-inactive reads "Consulting income (inactive)". These may ship and do not block: 7, 8, 9, 12, and the dotted underline on the picker tag.

### @team-lead — 2026-12-11

PR opened: https://github.com/richmosko/polycarpic/pull/222. Awaiting Validate.

### @team-lead — 2026-12-12

Validate passed; merging via PR #222. Closing. The Principal accepted ruling Q1 for this loop on 2026-12-12 (SECURITY R-46); the widening of hand entries to linked accounts is POLY-216.
