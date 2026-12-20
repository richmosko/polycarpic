# POLY-262 design check: built screens

Build 61af346f3. I read the frontend-262 shots at `.claude/worktrees/frontend-262/temp/poly-262-built/`: 27 states, each at 1280 and at 390, 54 files. I checked each against `account-picker.html`, `general-ledger.html` (`#chart`, `#journal-lines`), `journal-entry.html#popover` and `design.md`.

**Verdict: pass.** No differences remain.

## Per state

| State | 1280 | 390 |
|---|---|---|
| picker-open | matched | matched |
| picker-focus | matched | matched (opens above the field; Post entry clear) |
| picker-search | matched | matched |
| picker-number | matched | matched (opens above; Post entry clear) |
| picker-none | matched | matched |
| picker-cleared | matched | matched (opens above; Post entry clear) |
| picker-closed | matched | matched |
| picker-closed-long | matched (cut with an ellipsis) | matched (fits at 390) |
| picker-deep | matched (Fiduciary fees above the chosen row) | matched (opens above; Post entry clear) |
| review-picker | matched (list 349 → 962) | matched (opens above; Post clear) |
| bank-picker | matched (right edge at the field's right edge) | matched |
| move-picker | matched | matched |
| add-under-picker | matched | matched |
| chart-owner | matched (Retained earnings and Net income level with 3100) | matched |
| chart-viewer | matched (no "start empty" line; locks on 4100 and 4200 only) | matched |
| chart-seedless | matched (computed lines level with 3100) | matched |
| template-preview | matched (first level one step in) | matched |
| journal-detail-D | matched | matched |
| journal-detail-C | matched | matched |
| journal-detail-G26c | matched (struck original, reversal and correction all debit-first) | matched |
| journal-register | matched (legs shown, debit first, credit indented) | matched |
| journal-popover-manual | matched (one amount a line) | matched |
| journal-popover-import | matched (one amount a line; the bank leg's lock kept) | matched |
| correct-picker | matched (list runs Account field → Credit column) | matched |
| ungroup-picker | matched (Category field width; opens above) | matched |
| combine-picker | matched (list runs Account field → Credit column) | matched |
| quick-category | matched | matched |

## On a phone the list opens above when there is more room there

This is right, and it is now the rule at every width (`design.md` Width and placement; spec "The picker, a tree", Placement). The room below ends at a dialog's sticky footer, so the list never covers the dialog's own buttons. The field stays in view, under the list.

## Not counted

These are not changed by this loop:

- The search field has no search icon.
- In New journal entry, matches show the Dr/Cr badge where other pickers show the tax treatment (the dialog's own `badge`).
- A deep-linked journal row's highlight breaks into one tint per cell on a phone.
- Quick category leaves the current category out of its list (the `filter` on `line.accountId`), so it shows no check.

## Not shot

- An empty top level opening to "No accounts to choose here." (the lead's ruling). It is drawn in text only (`design.md`, spec). qa's test covers it (ae48599f1).
