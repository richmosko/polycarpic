# POLY-219 design check — build 573905cc, reshoots at 20cbdc70

Built shots (`frontend-219/temp/poly-219-built/`, 1440 and 390) against `docs/DESIGN/styled-screens/correct-imported.html` and `journal-entry.html#correct-about`. 390 read first, then 1440. Reshoots and the owed states are at tip 20cbdc70.

**Counts:** 0 must-fix open (F1 fixed at 1f4ab6a4, seen in the 20cbdc70 shot) · 7 may-ship · every state shot.

## Findings

| # | Mark | State(s) | Difference |
|---|---|---|---|
| F1 | must-fix — fixed | correct-why (1440; same markup at 390) | "Adjust balance" in the why popover renders as plain text: no underline and no colour, so it cannot be seen to be a link (WCAG 1.4.1). The markup is `<a class="je-link">`; the `.je-link` underline from `screen.css` does not reach it inside `CorrectImportDialog`. Drawn: underlined like every `.je-link`. Fixed at 1f4ab6a4; correct-why-1440 at 20cbdc70 shows it underlined. |
| F2 | may-ship | posted, quick-* (manager view, both widths) | Card subtitle. Drawn: "Posted transactions, newest bank date first. Rows that share a Journal ID were grouped into one entry. Change a category here, or open a Journal ID to correct the entry." Built: the first two sentences only. |
| F3 | may-ship | quick-desc, quick-desc-dialog (both widths) | Blank description leaves an empty slot between separators. Built: "Change category? · Mar 5 · −$9.99" and "Imported · Mar 5 · · −$9.99 · Primary Checking…". The drawing's case has a description (hidden formatting characters), so it shows no blank slot; the fix is to drop an empty part before joining ("Change category? Mar 5 · −$9.99", "Imported · Mar 5 · −$9.99 · …"). |
| F4 | may-ship | popover-grouped (not drawn; both widths) | The import line names one payee for the whole entry. Built: "Imported from Primary Checking · Bank Y via Fake · Mar 9 · Paint Store A · −$21.00". Suggested, as the dialog header words it: "… · Mar 9 · 3 bank transactions · −$21.00". |
| F5 | may-ship | posted, viewer, viewer-corrected-popover | Account codes show only on rows with the pencil: grouped and viewer rows read "Not deductible" without "7100 ·"; the viewer's crossed original/reversal legs read "7050" without "· Not deductible". Drawn: "code · treatment" on every category line. |
| F7 | in this loop — redrawn | every dialog state with a bank line (1440) | The locked bank line's account path is cut at the end. Built: "Assets › Cash and cash equival…", so the bank account's name is not visible on the line. The drawing cuts the same way ("Assets › Cash and cash equivalents › B…"), so the build matches it, but the drawing is wrong: on a bank line the leaf is the part that matters. The name is still shown in the header ("Primary Checking"), in the (i) text and in the path's tooltip, so it can ship. Fix for both: keep the leaf and collapse the middle ("Assets › … › Bank Y checking"). The 390 layout wraps the full path. |
| F8 | in this loop — wording ruled | correct-posting, correct-why (two-row Hardware entry, both widths) | The bank-line note counts two lines as a range. Built: "Lines 1 to 2 are from the bank, so their account, amount and date can't change." Should read: "Lines 1 and 2 are from the bank, …"; "Lines 1 to 3" stays for three or more. |
| F6 | may-ship | quick-done, corrected (1440) | The toast sits over the last row's Posted by, Journal ID and Amount until it times out. Drawn: same corner; acceptable while transient. |

## The (i) popovers

| State | 390 | 1440 |
|---|---|---|
| correct-about | match — opens inline under the header, pushes the form down; Cancel and Post correction stay visible | match — floats under the (i), clear of the footer |
| correct-why | match — opens inline under the bank line inside the scroll area; footer visible; the Adjust balance sentence is reached by scrolling | match (F1 fixed) — floats over line 3's fields, clear of the footer |
| d12-correct-about | match — inline; footer visible; text ends "…and the entry's history shows all three." as drawn | match |
| d12-opening-about | match — inline; footer visible | match — clear of the footer |
| d12-adjust-about | match — inline; footer visible | match — clear of the footer |

Neither popover covers the footer buttons at 390.

## Per state

| State | 390 | 1440 |
|---|---|---|
| posted | F2; Corrected badge and pencil match | F2, F5 |
| popover | match (floats over the rows; Correct entry) | match (Correct entry footer, no GL link) |
| popover-transfer | match | match |
| popover-grouped (extra) | F4; trail scrolls, Correct entry reachable | F4 |
| quick-picker | match (hint under the options) | match (hint "Changing the category posts a correcting entry…") |
| quick-confirm | match (bottom sheet) | match |
| quick-desc | F3 | F3 |
| quick-desc-dialog | F3; Description marked, Post disabled, "Fix the description to post." | F3 |
| quick-refused | match | match |
| quick-network | match | match |
| quick-done | match | F6 |
| correct | match | match |
| correct-category | match | match |
| correct-text | match | match |
| correct-inactive | match | match |
| correct-grouped | match ("Lines 1 to 3 are from the bank…") | match |
| split | match | match |
| split-off | match | match |
| split-picker | match (the open list overlaps the footer while open, as any open list does) | match (return-of-capital text) |
| split-posting | match | match |
| correct-posting | F8; fields and Cancel disabled, Posting… | F8 |
| corrected-wf-popover | match | match |
| posted-transfer | match ("matched transfer — 1 entry", other account, no pencil) | match |
| corrected | match (toast) | F6; row reads "Split · 2 lines" with Corrected |
| corrected-popover | match | match |
| original-popover | match (Open JE-000014) | match |
| viewer | match ("A manager", no pencils) | F5 |
| viewer-popover | match (no Correct entry) | match (no Correct entry) |
| viewer-corrected-popover | F5 | F5 |
| refused-corrected | match | match |
| refused-corrected-bare | match | match |
| refused-role | match | match |
| refused-check | match | match |
| refused-not-postable | match | match |
| refused-import-check | match | match |
| refused-network | match | match |
| d12-correct (extra) | match | match |
| d12-correct-about | match | match |
| d12-opening-about | match | match |
| d12-adjust-about | match | match |

## Final check at b7b11dd1

Checked against the spec at d941b72b (placement, dismissing, toasts) and 3161133e (F7, F8), at 1440 and 390.

| Shot | 390 | 1440 |
|---|---|---|
| flip-picker (bottom row, Whole Foods) | match — opens above the cell, in view | match — opens above the cell |
| flip-confirm | match — the bottom sheet | match — opens above the cell, footer in view |
| f7-f8-grouped (two-row Hardware) | match — the full path, wrapping; "Lines 1 and 2 are from the bank…" | match — "Assets › … › Bank Y checking"; "Lines 1 and 2…" |
| toast-corrected | match — the x at the end, full width less 12px | match — the x after View |
| toast-refusal (For review row, 409) | match — destructive tier, Review and the x | match |
| corrected-twice-popover (Twice Diner) | match — both reversed entries in the trail | match |

Two may-ship points for POLY-218, outside this loop:

- **corrected-twice-popover:** both struck entries are headed "Original entry … — reversed", but JE-000017 was itself a corrected entry. Suggested heading: "Corrected entry JE-000017 (Mar 14) — reversed".
- **toast-refusal:** the For review row's 409 copy says "Close and open it again to see the latest.", but a toast has no Close; its action is Review. Suggested: "Review it again to see the latest." This copy predates this loop.

**Verdict:** the build at b7b11dd1 matches the design. No must-fix is open. F1, F7 and F8 are fixed. F2–F6 and the two points above go to POLY-218.
