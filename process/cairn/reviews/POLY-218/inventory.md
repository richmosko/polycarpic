# POLY-218 inventory (frontend-lead, against 0fb9f9b9)

Every item in the issue body and comments, checked against the tree. Marks: **met** / **build** / **decide** / **filed**. Sizes: XS < 10 lines, S < 40, M < 120 (code + test).

## Issue body (criteria)

| # | Item | Mark | Evidence today / size |
|---|---|---|---|
| B1 | Pt 7: opening Balance field left-aligned body type; pre-fill "13,000.00" vs typed "13000.00" | build | `.ob-amt` has no mono/right rule (`journal.css:87`); `typedCents` strips commas, so posting is safe. S: right-aligned mono; pre-fill without the comma |
| B2 | Pt 8: opening info note gap and size | build | `.ob-gloss` is `gap: 6px; font-size: 12px` (`journal.css:144`); drawing is 8px, 13px. XS |
| B3 | Pt 9: "Post opening balance" wraps to three lines at 390 | build | footer buttons `flex: 1` share width with Cancel (`journal.css:93`). S, 390 shot |
| B4 | Pt 12: corrected popover runs off the phone screen | build (likely met) | the `--pop-max` clamp (POLY-222) now caps every entry popover; I confirm with a 390 shot and fix only if it still overflows. XS |
| B5 | Dotted underline on Dr/Cr (picker tag, sentence) | build | no `abbr` rule anywhere; `NormalBadge.svelte`, `.leg-side` take the browser's dotted underline. XS |
| B6 | `styled-screens/transactions.html` draws "Open in General Ledger" (l.352) and "Dismiss possible duplicate" (l.571) in popovers | build | both still present; the nav item (l.30) and the comment (l.48) stay. XS. **Doc owner (ux-designer) reads the diff.** |
| B7 | Corrected badge border assert (`journal-entry.spec.ts:122`) shown red on a planted fault | build | plant: `.badge-corrected { border-color: transparent }` → the assert's `rgba(0, 0, 0, 0)` branch fails. Recorded in `planted-faults.md`. XS |
| B8 | ARCH §3.2 cross-references drifted | build | the numbered refs `§3.2.N` predate the inserted items (Postable, Inactive, Removal, Income→equity): `§3.2.7` means Gapless Journal ID (now item 11), `§3.2.8` Lots (now 12), `§3.2.9` Hash chain (now 13); about 27 refs in ARCH (l.207–1622). Each checked against its sentence. S. **Doc owner (architect) reads the diff.** One ref is in SECURITY (l.2065, `§3.2.9`), outside my paths: the lead routes it to seceng or widens the paths |

## Comments

| # | Item | Mark | Evidence today / size |
|---|---|---|---|
| C1 | For review row's Post answer for `changed`: "Close and open it again" vs the spec | build | `refusals.ts:89` serves the dialog text to the row toast too; the spec (`design-system-spec.md:786`, `import-review.html#row-post-changed`) reads "**Not posted.** <payee> changed since you loaded the page, so nothing was posted. Review it again." Align the code to the spec. S |
| C2 | D3: review dialog "Memo" label → "Description" | build | `ReviewDialog.svelte:287,291` (and the error line's "A memo"). XS |
| C3 | F2: Posted card subtitle | met (manager) / build (viewer) | manager text matches the current drawings; the viewer drawings (`journal-entry.html`, `import-review.html`, `linked-entries.html`) add "Viewers see “A manager” as the poster.", which the build lacks. XS |
| C4 | F3: blank description leaves "· ·" | build | `QuickCategory.svelte:160`, `CorrectImportDialog.svelte:249`, `UngroupDialog.svelte:240`, `ImportPopover.svelte:77`: drop empty parts before joining. S |
| C5 | F4: grouped popover names one payee | met | `ImportPopover.svelte:77` reads "description · N bank transactions" for 2+ bank lines |
| C6 | F5 (list): grouped and viewer rows lack the account code | build | `postedTags` (`list.ts:87`) joins tax tags only; `LineDTO.number` is already on the row. S |
| C6v | F5 (viewer trail): crossed legs lack "· Not deductible" | filed | same as C13: the trail read's role rule |
| C7 | F6: corrected toast over the last row at 1440 | decide | ux-designer marked it "acceptable while transient". Options: close as no change (my recommendation) or lift the toast above the list's last row. Whose: lead / ux-designer |
| C8 | Row corrected twice heads the middle entry "Original entry" | build | `ManualPopover.svelte:59`, `ImportPopover.svelte:240,245`: an original another original's `replacedBy` names was itself a correction → "Corrected entry JE-n (date) — reversed" (design check's text). Web only. S |
| C9 | For review 409 toast says "Close" | build | same fix as C1 |
| C10 | Folded account path: "…" becomes a "Show full path" button that unfolds in place; touch | build | `AcctPath.svelte` (`short` only: the lines grid). Button, `aria-expanded`, 44px touch target on phone; shared component. M. Desktop + 390 shots of each state |
| C11 | A2: Posted read's two extra queries | filed | `entryTrails`, `bankLinesOf` in the Posted read (`packages/ledger`): a read's query shape on a guarded path; ruled "watch in the suite-time delta, no threshold" |
| C12 | Future "close a bank account" issue designs its own states | filed | a note for a future issue; nothing to build |
| C13 | A viewer sees tax treatment in the trail | filed | **The Principal's answer is already in the file** (2026-12-14, "show it"). The fix changes what the trail read returns to a viewer (a read's role rule, seceng at a ruling), so it does not fit Light. Not built |
| C14 | (i) "Debit and credit, in plain words" opens its own popover | build | `EntryLines.svelte:94` is a `<details>`; becomes an (i) popover like the others. S–M. Shots |
| C15 | Fold the two amount parsers | filed | `packages/ledger/src/import-ungroup.ts` `units()` and `pair.ts` `unitsOf()`: the ungroup write's amounts. Guarded path (amounts, posting) |
| C16 | 390 wrap pin: subtitle's signed amount on one line never shown red | build | `ungroup.spec.ts:236–238`; plant: drop the `.nowrap` rule; if it still holds, widen the amount so the test can fail. XS, recorded in `planted-faults.md` |
| C17 | Grouped original's "Imported from" shows count and signed total; description is cleared if wanted | decide | Whose: the Principal (through ux-designer). Options: keep form (b) (today) or add the original's description. Web only if wanted (`ImportPopover.svelte:90`), XS |
| C18 | The drawn inactive pre-filled category state had no test before it was removed | met | the state no longer exists; nothing to test |
| C19 | POLY-223: grouped entry's tag lacks the account number and each row repeats the category | build (number) / decide (repeat) | the number is C6. The repeat: rows of one entry each show the category. Whose: ux-designer; options: keep, or show it on the entry's first row only. XS once decided |

## Notes

- No build-now item reaches a guarded path: every one is page code, CSS, copy, a test, or a doc correction.
- Screens: desktop and 390 px shots of every changed state go to this worktree's `temp/`.
