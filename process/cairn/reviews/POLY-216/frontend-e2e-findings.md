# linked-entries.spec.ts run against df5a6e01 (frontend-216, slot 2026-12-13)

First run was blocked by two fixtures: `custodial-fixtures.ts:5` and `export-fixtures.ts:4` import `hand-guards` without `.ts` (Node ESM refuses). With that patched locally: 19 failed, 1 passed. After the spec edits below (applied locally, not committed): 8 failed of 20, and every remaining failure is on the spec side or on ux-216's open question 4.

Spec side (qa-216):
1. Menu trigger: the drawn name is "Actions for Primary Checking" (the custodial account's name, spec line 964), not "Actions for 1100-001". Lines 33-34, 70, 154 (brokerage: "Actions for Brokerage").
2. Ledger names carry the mask here ("Bank Y checking ··1234"): two Bank Y checking accounts exist, so the chart's naming rule adds it. Regexes "What you own in Bank Y checking goes down", "starts at", toast "· Bank Y checking $12,480.00", `getByText('Bank Y checking')` (strict-mode violation, 4 matches) need the name with its mask, or the fixture needs one checking per institution.
3. `await button(page, 'Post adjustment').click()` in the duplicate tests: the check runs when Amount or Date commits, so the warning is already there and Post adjustment has been replaced by Post anyway. Drop the click; assert the warning. Same for the amount-0 test (line 112-113) and the opening-date test (line 210): Post is aria-disabled, the error text shows without a press. A click on an aria-disabled button waits forever.
4. Posted popover: the trigger is the Journal ID button in the row (`.je-link`), not the row, and the popover is not a role=dialog or a region (journal-entry.spec.ts finds it by text). Lines 253, 269.
5. Match button: now a `<button>` (df5a6e01); before it was a link.

Open with ux-216 (frontend-gaps.md item 4): the spec says line 1 is the linked account; the drawn #adjust-filled and #adjust-pending put the debit first (Decrease: line 1 = DR 3200). qa's line 92 regex expects the drawn order (`Line 1 DR Equity`). Built to the spec text until ux answers.

Phone (390px) and seed-less, run with a scratch spec (deleted): no horizontal overflow on the cards page, Adjust dialog with the duplicate warning, or the opening dialog; Post anyway, Match to that transaction instead and Cancel inside the viewport; the dialog footer sticks. Spare Checking (no imports): Set opening balance listed aria-disabled with "Available after its first import, so its date can sit before the feed." Entity with no custodial accounts: empty state carries "Adjust balance and Set opening balance appear on each card once it exists." and no Actions button.
