# POLY-262 design check: built screens

I read the frontend-262 shots at `.claude/worktrees/frontend-262/temp/poly-262-built/`: 21 states, each at 1280 and at 390, 42 files. I checked each against `account-picker.html`, `general-ledger.html` (`#chart`, `#journal-lines`), `journal-entry.html#popover` and `design.md`.

**Verdict: not a pass yet.** There are 3 differences, 1 known open item, and 6 views not shot.

## Per state

| State | 1280 | 390 |
|---|---|---|
| picker-open | matched | matched |
| picker-focus | matched (opens above the field, fits) | D1 |
| picker-search | matched | matched |
| picker-number | matched | D1 |
| picker-none | matched | matched |
| picker-cleared | matched | D1 |
| picker-closed | matched | matched |
| picker-closed-long | matched (cut with an ellipsis) | matched (fits at 390) |
| picker-deep | matched (Fiduciary fees above the chosen row) | D1 |
| review-picker | matched (list 349 → 962) | D1 |
| bank-picker | known open (runs past the page edge) | matched |
| move-picker | matched | matched |
| add-under-picker | matched | matched |
| chart-owner | D2 | D2 |
| chart-viewer | D2; viewer rules matched (no "start empty" line, locks on 4100 and 4200 only) | D2 |
| chart-seedless | D2 | D2 |
| journal-detail-D | matched | matched |
| journal-detail-C | matched | matched |
| journal-detail-G26c | matched (struck original, reversal and correction all debit-first) | matched |
| journal-register | D3 | D3 |
| journal-popover-manual | matched (one amount a line) | matched |

## Differences

1. **D1: on a phone the open list covers the dialog's footer buttons.** Post entry and Post sit behind the list's foot in `picker-focus`, `picker-number`, `picker-cleared`, `picker-deep` and `review-picker` at 390. The rule (spec "The picker, a tree", Placement) is that the list takes the room inside the dialog body and never covers the dialog's own buttons. Fix: bound the list's height by the dialog body above the sticky footer.
2. **D2: Retained earnings and Net income sit at the Equity name's edge, not one step in.** The rule (spec § Retained earnings and Net income) puts their names at the same indent as 3100 and 3200 beside them, as Equity children. In the built chart they are one step left of 3100 in all three chart states, at both widths.
3. **D3: the register's opened entry is an empty dashed box.** No legs, no skeleton and no error line show, at either width. Retake it with the legs loaded. If the legs never appear, it is a page fault, not a shot problem. The journal form on the register stays unchecked until then.

## Known open

- **Bank categories:** the list runs past the page's right edge at desktop. It is being fixed. Recheck it on the fix.

## Needed before a pass: one shot each, at 1280 and 390

- **ImportPopover:** the journal form in the imported entry's popover.
- **TemplatePreview:** the first-level indent in New entity's preview table.
- **Correct:** the picker in its lines grid, widened to the Credit column.
- **Ungroup and Combine:** their pickers in their grids, for width and placement.
- **QuickCategory:** the Posted Category cell picker, which has its own trigger and width (`popClass`).

## Seen and not counted

These are not changed by this loop:

- The search field has no search icon.
- In New journal entry, matches show the Dr/Cr badge where other pickers show the tax treatment (the dialog's own `badge`).
- A deep-linked journal row's highlight breaks into one tint per cell on a phone.
