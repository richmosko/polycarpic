# POLY-301 review

Risk script: `low` (design docs and tracker files). No reviewer; the lead read the diff against the two criteria and looked at every redrawn state at both widths. The first real use of the `design` skill (owed on POLY-282).

## Criterion 1: the drawings

Changed by `redraw.py` in this folder, which asserts every count and leaves no earlier picker markup behind.

| Drawing | Open pickers redrawn | Closed fields now showing the name alone |
|---|---|---|
| contra-accounts | 2 | 19 |
| correct-imported | 2 | 23 |
| custodial-feeds | 1 | 7 |
| journal-entry | 3 | 112 |
| linked-entries | 5 | 22 |
| Total | 13 | 183 |

Twelve of the thirteen open pickers show a search, so each is the picker's flat list of finds: the name with the match marked, the path under it, no number, the Dr or Cr or Contra badge at the right, a note where the account has one. A search with nothing to offer keeps its own sentence. The thirteenth, Adjust balance with nothing typed, is the tree: five top levels, Equity open on Reconciliation adjustments with its check. "Not listed" text sits behind the closed line "Why some accounts aren't listed"; the Change category foot stays a foot, as the app passes it.

The plan on the issue said 193 closed fields; the count is 183. The first count also caught ten numbers on posted entry lines, which are not picker fields and are left as they are.

`docs/DESIGN/screen.css` gains two rules: the italic note under a found account, as the app's `picker.css` has it, and a labelled picker field as a block (finding 1). DESIGN 0.75.0. No thumbnail changed: each drawing's first state is byte-identical before and after.

## Criterion 2: looked at in a browser

Headless Chrome, 1280 wide, and 390 wide in a framed page. `matches` means the state matches `account-picker.html` and what `CategoryPicker.svelte` renders.

| State | 1280 | 390 |
|---|---|---|
| contra-accounts `#picker-under` | matches | matches |
| contra-accounts `#picker-je` | matches | matches |
| correct-imported `#quick-picker` | matches | matches (finding 2) |
| correct-imported `#split-picker` | matches | matches (taller frame: the picker is below 900 px) |
| custodial-feeds `#je-picker` | matches | matches |
| journal-entry `#picker` | matches | matches |
| journal-entry `#picker-inactive` | matches | matches |
| journal-entry `#picker-kept` | matches | matches |
| linked-entries `#adjust-offset-picker` | matches | finding 1, fixed, then matches |
| linked-entries `#picker-obe` | matches | matches |
| linked-entries `#picker-transit` | matches | matches |
| linked-entries `#picker-gains` | matches | matches |
| linked-entries `#picker-adjustments` | matches | matches |

No two of the 26 shots are byte-identical.

Findings:

1. **Must fix, fixed.** At 390 the Adjust balance picker was a sliver about 30 px wide down the dialog's left edge. The drawing had the same fault before this change (shot of the earlier file): the field is an inline `span`, and its pop-over took that span's width. `.field > .combo-field { display: block; }`; retaken at both widths.
2. **May ship; about the app, not the drawing.** At 390 a find's path is one line cut with an ellipsis, so on "Non-deductible expenses › Food, Dining, & Alcohol" the tax treatment that follows the path is cut off, and the tag at the right is hidden at that width. The earlier drawing wrapped the path and showed the treatment on its own line; the app does what the drawing now shows.
3. **May ship; about the app.** `ADJUST_PICKER_FOOT` in `apps/web/src/lib/journal/copy.ts` says "3200 Reconciliation adjustments first". That is true of a search. With nothing typed the picker is a tree and the account sits under Equity. The drawing keeps the app's sentence.

Not checked: dark theme; the 183 closed fields one by one (the script counts them, and the shots show eleven); the folded lines of an entry at 390, which still show the number before the name and are not picker fields.

## What the design skill changed

- "Every state, by name, at both widths": the fault in finding 1 is in one state at one width, and a look at a few states would have missed it.
- "`cmp` each new shot": used on the 26 shots and on each drawing's first state, which settled the thumbnails without a look.
- "Change it with a script whose every replace is asserted": the script's own assertion caught the wrong count of closed fields.
- Gaps: `references/captures.md` gives the 390 recipe as not run. It was run here and works; a picker low in a dialog needs a taller frame, and `sips -c` crops from the centre.
