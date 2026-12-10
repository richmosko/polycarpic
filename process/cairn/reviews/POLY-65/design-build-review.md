# POLY-65 built screens vs design c79b9929

Reviewer: ux-designer. Built: frontend-65 temp/poly-65-built/ (24 PNGs, 12 states x desktop/phone). Data differs from the drawings (Review Trust, one category), so row content is not compared, only layout, wording and behaviour visible in a still.

Counts: 12 states reviewed; 3 must-fix (M1-M3), 10 should-fix (S1-S10, not blocking merge), 1 accepted divergence (A1); 15 states not reviewed.

## Per state

| State (built file) | Design anchor | Result |
|---|---|---|
| chart-of-accounts desktop/phone | chart-of-accounts.html #list | Match on wording, classes, badge, groups, empty-group text, tax badges. S1, S2, S3, S4, S9; A1. |
| chart-add-dialog desktop/phone | #add | Wording matches. S5, S6. |
| chart-rename-dialog desktop/phone | #rename | Match. |
| chart-placeholder-map desktop/phone | #map-placeholder | Wording matches. **M1**; S10. |
| chart-placeholder-journal desktop/phone | #journal-placeholder | Wording matches. **M1**; S10. |
| chart-viewer desktop/phone | #viewer | Wording matches, no buttons. S7. |
| rules-bank-empty desktop/phone | rules.html #bank-empty | Wording, h2 and subnav match. S8. |
| review-list desktop/phone | import-review.html #sources | Subnav, "No category yet" and the reason match. **M2** (desktop). Phone matches. |
| review-dialog-none desktop/phone | #suggest-none | Match: no-suggestion note, G2 text, footer "Line 2 needs a category…". |
| review-dialog-picker desktop | #account-search | Match: search field, number, name, group path, treatment; Suspense listed with no treatment (spec: line 2 lists other postable accounts). S5. |
| review-dialog-picker phone | #account-search | **M3**. |
| review-dialog-rule desktop/phone | rule row | Match. |
| posted-tab desktop/phone | #posted-tab | Match: Category column, path, treatment under it. |

## Must fix before merge

- **M1. Placeholder tabs: the onward link does not read as a link.** "Open Custodial Accounts" and "Open Posted" render as plain body text (no underline or link colour). They are the tabs' only way on; unstyled they read as a dead end. Use the link style (`je-link`: underlined) as in the design.
- **M2. For review row, desktop: the category leaf is cut off.** "Non-deductible living expenses › Office s…" hides the category itself. The path wraps and the leaf is shown in full (design: wrapped path, never an ellipsis on the leaf). Phone already wraps.
- **M3. Review dialog, phone, picker open: the listbox overflows the dialog.** The popover runs past the dialog's right edge and the dialog content shifts left and is clipped ("eview and post", "ate", "NES"). The listbox must fit inside the dialog width at 390px (full width of the field, options wrapping), with no horizontal scroll.

## Should fix (not blocking)

- S1. Read-only rows (assets, liabilities, equity accounts) are in normal ink; design shows them muted so the editable categories stand out.
- S2. The lock for 4100/4200 sits beside the name; design puts it in the action column with the tooltip "Kept up by the books from your lot sales; it can't be renamed." Wherever it sits, it needs that tooltip and accessible text.
- S3. Class and group numbers are not bold; design sets them in the foreground weight of the group row.
- S4. "What each tax treatment means" uses the browser's triangle marker; design uses the `info` icon.
- S5. The category pickers (Add's Under, review line 2) show no chevron, so they read as text fields. Add the up-down chevron of the design's combobox.
- S6. Add dialog: no close (×) in the header; the lock note is not in its muted callout box; the single treatment is not in its card; the "Number" label is missing above "Given when you add it…".
- S7. Viewer note is plain text; design shows it as the bordered note with the `eye` icon.
- S8. Rules empty: "Custodial Accounts › Connections" is plain text with ">"; design links it to Connections and uses "›".
- S9. Phone: Add category is not full width under the page line; design makes it full width.
- S10. Placeholder card title is body weight; design uses the card title style.

## Accepted divergence

- A1. Indentation: built indents every account one step under its class or group, and sub-accounts two. Design indented only custodial sub-accounts and categories under categories. The built tree reads better; the design will follow it (spec "The list" to be updated by ux-designer).

## Not reviewed (not reachable with today's fixtures)

Bank categories with rows, #bank-map, #bank-saved, #bank-stale, #bank-stale-cleared, #bank-bad-account, #bank-save-failed, #bank-save-error, #suggest-bank, #blocked-card, the Add error states (name missing, hidden characters, duplicate, refused, range_full), #tax-treatments (disclosure open), #loading, #posted-tab-viewer, #entry-popover.

# Second pass (p2-*, markup 3c7c7668)

Counts: 23 states reviewed (46 PNGs). First-pass M1, M2 fixed; M3 not re-shot. S2, S4, S5, S6, S7 fixed. 2 new must-fix (M4, M5), 5 new should-fix (S11-S15). 1 question for the lead (Q1).

| State | Result |
|---|---|
| p2-chart-person | Match: 71 template rows in order, numbers, names, treatments, nesting. 7990 absent (the fixture entity has no pre-category expenses), not reviewed. |
| p2-chart-tax-explainer | Match (structure; phone too small to read every gloss). |
| p2-add-dialog, p2-add-choose-treatment | Match, including the close button, lock callout, radio cards, Number label and the disabled footer hint. |
| p2-add-name-missing, p2-add-name-chars | Match. |
| p2-add-duplicate | **M4**; desktop shot shows no dialog (re-shoot). |
| p2-rename-dialog | Match. |
| p2-placeholder-map | M1 fixed (link styled). |
| p2-chart-viewer, p2-chart-trust-viewer | Match; S7 fixed. S11. |
| p2-bank-rows, p2-bank-saved | Match. Q1. |
| p2-bank-map-open | S12 (phone). |
| p2-bank-stale | Text matches. S13. |
| p2-bank-bad-account, p2-bank-save-error, p2-bank-save-failed | Match, including "still suggests 7255 Groceries". |
| p2-bank-viewer | Note matches. S14. |
| p2-review-list | M2 fixed (path wraps). Bank-suggested rows and the blocked-card row text match. |
| p2-review-dialog-first | Bank suggestion note, Change the mapping, tax line match. S15. |
| p2-review-dialog-blocked-card | **M5**. G5 text and the footer match. |
| p2-posted-viewer | Header note matches; empty list shows only column headers (pre-existing Posted behaviour, not this loop). |

## Must fix before merge (second pass)

- **M3 (still open, not re-shot).** Review dialog, phone, line-2 picker open: send a shot showing the listbox fits inside the dialog.
- **M4. Add, duplicate: the message names the wrong account.** Built: "7000 Groceries is already under 7000 Non-deductible living expenses." The first number must be the existing sibling's own number ("<number> <name> is already under <parent number> <parent name>"). Also: Groceries is 7255 under 7250, not a child of 7000, so a duplicate refusal under 7000 should not happen at all. If the fixture stubbed the 409, say so; if the server returned it, the sibling check is wrong (qa/backend).
- **M5. Blocked card dialog: line 1's Account cell is blank.** Design shows "No liability account" there (muted). A blank cell reads as a rendering fault.

## Should fix (second pass)

- S11. Bare-groups entity (Chart Trust) uses the full intro; design's empty intro is "Every account in <entity>'s books, in number order. Its categories, the income and expense accounts transactions are sorted into, start empty: add them under the four groups." (manager); for a viewer the full intro is acceptable.
- S12. Bank picker, phone: options squeeze the name into a narrow column beside the treatment ("Section / 1256 / contracts,"). On phone put the treatment under the name.
- S13. Stale line has no `info` icon (design: icon + muted text).
- S14. Viewer: header should read "Suggests", and the cell shows "<number> <name>" as in the picker, not the full path.
- S15. Rule tick reads "Always use Non-deductible living expenses > Food, Dining, & Alcohol > Restaurants for "Airline Co""; design: "Always use Restaurants for "Airline Co"" (the category name only).

## Question for the lead

- Q1. Bank category names show as provider codes ("FOOD_AND_DRINK_GROCERIES", "TRAVEL_FLIGHTS"), quoted the same way in the review note. The fixture is the fake provider, but Plaid's personal_finance_category sends the same code form. The design shows "Food and drink › Groceries". If real imports carry codes, the page needs a display name (a fixed code→label map); otherwise every row and the suggestion note will read as codes. Needs architect/product word; not blocking this loop if Plaid is not yet live.

## Not shot (second pass)

#loading, #entry-popover (out of loop), #bank-stale-cleared, range_full.

## First-pass fixes, confirmed on p2 (13)

| Item | Status |
|---|---|
| M1 placeholder links | Fixed |
| M2 review row leaf | Fixed (wraps, desktop and phone) |
| M3 phone picker in review dialog | Not shot; unverified |
| S1 read-only rows muted | Fixed |
| S2 lock in action column | Fixed |
| S3 class and group numbers bold | Fixed |
| S4 disclosure `info` icon | Fixed |
| S5 picker chevrons | Fixed |
| S6 Add dialog (close, callout, card, Number label) | Fixed |
| S7 viewer note with `eye` | Fixed |
| S8 Rules empty: Connections link | Not shot (bank-empty not in p2); unverified |
| S9 phone Add category full width | Fixed |
| S10 placeholder card title | Fixed |

Fixed 11 of 13; unverified 2 (M3, S8).

## The two texts the lead noted (p2-bank-rows)

- **T1 (must-fix, M6). Section line.** "Map one to a category of Chart Person (Person)'s and For review suggests it" does not parse; the design's own wording was at fault. Now (design 54102089): "Banks send their own category with many transactions. Map a bank's category to one of <entity>'s categories, and For review suggests that category for its transactions, naming the bank's category as the source. A rule for the payee comes first." Separately, "<entity>" is the entity's plain name ("Chart Person"), never the selector's "(Person)" type suffix; the suffix also appears in the chart intro, the Add subtitle and the review checks for the manager shots, so fix it everywhere prose names the entity.
- **T2 (must-fix, M7). Source line.** "from fake" shows the provider key. It reads "from <provider display name>", the name Custodial Accounts › Connections already shows: "from Fake source", "from Plaid". Yes, the provider needs a display name, and one exists: the connections read carries `providerName` ("Fake source") from the provider registry. If GET …/provider-categories returns only the key, either add the name to that read (architect) or have the client look it up in the providers list it already has; never print the key.

## Still unshot

#loading, range_full, #bank-stale-cleared, #bank-empty (for S8), the phone picker in the review dialog (M3), a Posted tab with rows seen by a viewer, #entry-popover (out of loop).

## Must-fix totals after both passes

Open: M3 (unverified), M4, M5, M6, M7. Should-fix open: S8 (unverified), S11-S15. Q1 open with the lead.

# Third pass (p3-*, origin tip incl. 543c45d0)

| Item | Result |
|---|---|
| M3 phone picker in review dialog | Fixed: the listbox sits inside the dialog's width at 390px, options wrap, treatment under the name. |
| M4 Add duplicate | Fixed: "7650 Dupe desktop is already under 7000 Non-deductible living expenses. Choose another name." (the earlier 409 was a real sibling added by the desktop run). |
| M5 blocked card line 1 | Not re-shot; frontend-65 reports fixed at 3677e0d5. Unverified. |
| M6 plain entity name | Fixed in the Rules line and the Add subtitle ("Chart Person's books"); the switcher keeps "(Person)", as it should. |
| M7 provider display name | Fixed: "from Fake source". |
| S8 Rules empty link | Fixed: Custodial Accounts > Connections is a link (">" for "›" is acceptable). |
| range_full (#add-refused class) | Match: "Not added. 7000 Non-deductible living expenses has no numbers left. Add the category under one of its categories instead." Shown at the top of the dialog body rather than above the footer; acceptable. |
| Row saved twice | Match: "Saved" on the row; frontend reports PUTs carry mapVersion 2 then 3. |
| Stale line | Match, with the `info` icon (S13 fixed). The shot is a stubbed stale after choosing Not mapped, not a true cleared-by-someone-else list. |
| Posted tab, viewer, with a row | Match: Category column with path and treatment, "Posted by A manager". |

Must-fix open after three passes: none confirmed open; M5 unverified (reported fixed). Should-fix: S11 open (bare-entity intro); S12, S14, S15 reported fixed, not re-shot.
Still unshot: #loading (harness cannot hold the skeleton), a true stale-cleared list (needs a second session), M5 after the fix.

## Verdict (against design 9af94386)

- Must-fix: M1, M2, M3, M4, M6, M7 closed on shots. M5 (blocked card line 1 "No liability account") reported fixed at 3677e0d5, not shot: the only item named open until one shot shows it.
- Should-fix open, not blocking: S11 (bare-entity intro uses the full intro). S12, S14, S15 reported fixed, not re-shot.
- Unshot states do not block: #loading is a skeleton in the table's shape with no words to check; a true stale-cleared differs from the shot stale state only in the picker showing "Not mapped", with the same line and code path (the re-read list).
- Verdict: design passes once M5's shot matches.

# Fourth pass (p4-*, code 65d44e2e)

- M5: closed. Line 1 Account reads "No liability account" (muted); G5 text and footer match.
- S11: closed. Bare-groups entity shows the empty intro.
- Final verdict: every must-fix closed on shots; should-fix S12, S14, S15 reported fixed (not re-shot), none blocking; unshot #loading and true stale-cleared do not block. Design passes.
- p4 phone shots checked too: line 1 "No liability account" on phone; bare Trust empty intro on desktop. Final: pass.

## Two texts on the blocked-card shot (lead's question)

- **M8. The empty line's texts are swapped.** The design puts the category wording on the accounts check (G2) detail: "Line 2 needs a category. Choose what this $12.00 was for." (and "Lines 3 and 4 need a category. Choose what each was for." etc.). The footer hint is short: "Choose a category for line 2 to post." ("…for lines 2 and 4…"). Built has "Line 2 needs an account. Choose where this $12.00 went to." on G2 (backend-65, packages/posting) and the long text in the footer (frontend-65). Must fix: one dialog naming the same gap two ways reads as two problems. A line that is not a category line (a transfer's other side) keeps the account wording.
- **M9. "you can save a draft meanwhile" contradicts a disabled Save draft.** Save draft is disabled until something changes, as designed, so the clause is false in the opening state. The clause is dropped: the G5 detail ends "Whoever runs this Polycarpic server can add the account." The button behaviour stays. Must fix (backend-65's G5 text).
- Design commit for both: see the sha in the lead's message.
