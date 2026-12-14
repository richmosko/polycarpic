# POLY-219 design check — build 573905cc

Built shots (`frontend-219/temp/poly-219-built/`, 1440 and 390) against `docs/DESIGN/styled-screens/correct-imported.html` and `journal-entry.html#correct-about`. 390 read first, then 1440.

**Counts:** 1 must-fix · 6 may-ship · 4 phone shots that do not show the state · 4 states with no shot.

## Findings

| # | Mark | State(s) | Difference |
|---|---|---|---|
| F1 | must-fix | correct-why (1440; same markup at 390) | "Adjust balance" in the why popover renders as plain text: no underline and no colour, so it cannot be seen to be a link (WCAG 1.4.1). The markup is `<a class="je-link">`; the `.je-link` underline from `screen.css` does not reach it inside `CorrectImportDialog`. Drawn: underlined like every `.je-link`. |
| F2 | may-ship | posted, quick-* (manager view, both widths) | Card subtitle. Drawn: "Posted transactions, newest bank date first. Rows that share a Journal ID were grouped into one entry. Change a category here, or open a Journal ID to correct the entry." Built: the first two sentences only. |
| F3 | may-ship | quick-desc, quick-desc-dialog (both widths) | Blank description leaves an empty slot between separators. Built: "Change category? · Mar 5 · −$9.99" and "Imported · Mar 5 · · −$9.99 · Primary Checking…". The drawing's case has a description (hidden formatting characters), so it shows no blank slot; the fix is to drop an empty part before joining ("Change category? Mar 5 · −$9.99", "Imported · Mar 5 · −$9.99 · …"). |
| F4 | may-ship | popover-grouped (not drawn; both widths) | The import line names one payee for the whole entry. Built: "Imported from Primary Checking · Bank Y via Fake · Mar 9 · Paint Store A · −$21.00". Suggested, as the dialog header words it: "… · Mar 9 · 3 bank transactions · −$21.00". |
| F5 | may-ship | posted, viewer, viewer-corrected-popover | Account codes show only on rows with the pencil: grouped and viewer rows read "Not deductible" without "7100 ·"; the viewer's crossed original/reversal legs read "7050" without "· Not deductible". Drawn: "code · treatment" on every category line. |
| F7 | may-ship | every dialog state with a bank line (1440) | The locked bank line's account path is cut at the end. Built: "Assets › Cash and cash equival…", so the bank account's name is not visible on the line. The drawing cuts the same way ("Assets › Cash and cash equivalents › B…"), so the build matches it, but the drawing is wrong: on a bank line the leaf is the part that matters. The name is still shown in the header ("Primary Checking"), in the (i) text and in the path's tooltip, so it can ship. Fix for both: keep the leaf and collapse the middle ("Assets › … › Bank Y checking"). The 390 layout wraps the full path. |
| F6 | may-ship | quick-done, corrected (1440) | The toast sits over the last row's Posted by, Journal ID and Amount until it times out. Drawn: same corner; acceptable while transient. |

## The (i) popovers

| State | 390 | 1440 |
|---|---|---|
| correct-about | match — opens inline under the header, pushes the form down; Cancel and Post correction stay visible | match — floats under the (i), clear of the footer |
| correct-why | match — opens inline under the bank line inside the scroll area; footer visible; the Adjust balance sentence is reached by scrolling | match except F1 — floats over line 2's fields, clear of the footer |
| d12-correct-about | match — inline; footer visible; text ends "…and the entry's history shows all three." as drawn | match |

Neither popover covers the footer buttons at 390.

## Per state

| State | 390 | 1440 |
|---|---|---|
| posted | F2; Corrected badge and pencil match | F2, F5 |
| popover | **shot shows the list, no popover** | match (Correct entry footer, no GL link) |
| popover-transfer | match | match |
| popover-grouped (extra) | F4; trail scrolls, Correct entry reachable | F4 |
| quick-picker | **shot shows the list, no picker** | match (hint "Changing the category posts a correcting entry…") |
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
| split-picker | **shot shows line 3 closed, no picker** | match (return-of-capital text) |
| split-posting | match | match |
| corrected | match (toast) | F6; row reads "Split · 2 lines" with Corrected |
| corrected-popover | match | match |
| original-popover | match (Open JE-000014) | match |
| viewer | match ("A manager", no pencils) | F5 |
| viewer-popover | **shot shows the list, no popover** | match (no Correct entry) |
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

## No shot

- **correct-posting** (dialog posting a one-line change; split-posting covers the look).
- **corrected-wf-popover** (popover after a quick change).
- **The transfer row at 573905cc.** Every shot shows the transfer pair as "Split · 0 lines"; drawn: the two bank accounts with no pencil.
- **D12 in the other hand dialogs** (opening-balance and adjust correct states): only the journal-entry dialog is shot.

Reshoot at 390 with the popover or picker in frame: popover, quick-picker, split-picker, viewer-popover.
