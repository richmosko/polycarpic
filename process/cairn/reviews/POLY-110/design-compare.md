# POLY-110: built export page against the design

- **Built shots:** frontend-110 `temp/poly-110-built/`, built from 7a1225b5.
- **Design shots:** `docs/DESIGN/styled-screens/export.html` at 001d1e2c, taken at the same sizes (1280×900, and a true 390×844 at 2x, isMobile).
- **Side-by-side images:** `/Users/mosko/Projects/polycarpic/.claude/worktrees/ux-designer-110/temp/cmp/side/<state>-<desktop|phone>.png`.
- **What I read:** every desktop pair (25 states). At phone width I read export, done, step-up, check-ok, working and locked. The phone rows in table A come from those six and from the shared CSS, so they apply to every state that uses the same part.
- **Not counted as differences:** the seeded data (entity names, counts, dates, "Harbor Co"). The design shows rows that need entries posted since the export (for example "37 entries posted since…"). The fixture has none posted since, so those rows are rightly absent.

## A. Differences

| # | State | Width | What differs | Change |
|---|---|---|---|---|
| 1 | check-changed | both | The built shot is byte-identical to check-ok (same md5). It shows "Unchanged through JE-000003" with Match, so the `changed` answer was never shot. Re-shoot it. If the stub really returned `changed`, the page is showing the wrong outcome. | build (re-shoot first) |
| 2 | export, check-*, first, last-empty, locked, no-mfa (anything with the counts card) | phone | The 5-cell counts grid leaves an empty grey 6th cell. The design spans the last cell across both columns: `.export-contents > div:last-child:nth-child(odd) { grid-column: 1 / -1; }` in screen.css. | build |
| 3 | export, first, locked, no-mfa, too-many, failed, dropped, done, working | phone | Buttons keep their natural width: the Export button, Export again, Done and Cancel export. The design makes the card's main button full-width at ≤760px, so it's a thumb-sized target. | build |
| 4 | export and every state with the Export card | phone | "This entity only · owners" stays on the heading row and crowds the title. The design drops it to its own line under the heading at ≤760px, as every card head in the system does. | build |
| 5 | done | phone | The fingerprint's Copy button sits on its own row, right-aligned and large. The design puts it on the label row, left, at the small size. Desktop matches. | build |
| 6 | check-ok, check-changed | phone | The Match/Differs badge wraps under the hash. The design keeps it on the same line, to the right of the hash. Minor. | build |
| 7 | working, working-start | desktop | Step 1 reads "At 14:03:11, at JE-000214", but the card header says "Started 21:45" and the entity's head is JE-000003. This is likely stub text. Confirm the time and Journal ID come from the file's header line, not constants. | build (confirm) |
| 8 | working, working-start | both | The built page hides the Last export card while an export runs; the design keeps it below. Either is fine. Hiding it keeps the page quiet while the user is told to keep it open. | design (accept build) |
| 9 | failed, dropped, too-big, too-many, locked, no-mfa | both | The built page also shows the Check an export card. The design omitted it in failed, dropped, too-big, locked and no-mfa. Re-check is owner-only with no step-up, so a no-MFA or locked owner of their own Person can use it, and a failed export doesn't stop a check. | design (accept build) |
| 10 | export, check-*, last-empty | desktop | The receipt puts the Exported badge on the date line; the design puts it on its own line above. The Export button sits to the right of the format text; the design puts it under the text, left. Both built layouts read cleanly at 1280. | design (accept build) |
| 11 | done | desktop | The file card has its icon inline with the name (the design puts it above), and the Copy button is a size larger. | either; no change needed |
| 12 | step-up | both | The passkey and backup-code links carry icons. That matches the shared Confirm-it's-you dialog, so the shared component wins. Focus lands in Password with the green ring, the right first stop. | design (accept build) |
| 13 | not-found | desktop | The header title reads "Page not found"; the design shows "Settings". That's the shell's own 404, which is correct. | design (accept build) |
| 14 | reached-from | desktop | The General Ledger menu holds only "Export this entity…", because the GL page isn't built yet. "New entry" will join it later. | none |
| 15 | locked | both | Singular wording, "1 of your entities is locked … to open it", is handled correctly. | none |

## B. Words, colours, order

I compared every desktop pair's wording. Apart from the rows above, the built words match the design word for word, including the five gaps answered in 001d1e2c.

- **Badge and callout colours:** Recorded and Exported are success. None yet is neutral. Match is success and Differs is destructive. too-many, too-big, dropped, check-other, check-unreadable and check-failed use the caution tint; failed and check-not-reached use the destructive tint; check-working and check-no-head are neutral.
- **Button order matches:** the step-up dialog is Cancel then Confirm; Choose another file sits at the right of the picked-file row.
- **Focus order:** in the Export card it runs Export button, then Copy, then Choose file, which is the DOM order the design has. I can only tell this from the step-up shot and the layout, not from a tab walk.

## C. #locked-all

#locked-all is for a user whose every entity is locked: a member of shared entities only, with no open entity. Their own Person is never locked; the banner says "Your own Person works as usual".

The design shows the status block that `entities-locked.html` gives every entity page in that case: "Your entities are locked", with the Set up MFA button.

The Settings-level locked banner does not cover this case. The banner sits above an open entity's card and assumes one is open. With every entity locked there is no card to sit above.

From the design side, Page not found is the weaker answer:
- It tells the user there is nothing at the address.
- It hides the one fix, setting up MFA.
- It reveals nothing the shell's status block doesn't already show on every other entity page.

If the architect rules it stays a 404 (R8: a locked entity is absent from the list), the 404 is acceptable only if the shell's own all-locked status block is also absent from the other entity pages for this user. Otherwise Export is the one page that contradicts the rest. If it stays a 404, I drop #locked-all from export.html (26 states) and point to `entities-locked.html` in the notes.
