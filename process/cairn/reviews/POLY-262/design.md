# POLY-262 design: the account picker, the chart indent, the journal entry card

Drawings:
- `docs/DESIGN/styled-screens/account-picker.html`, 7 states.
- `general-ledger.html`: `#chart`, and `#journal-lines` for a three-line and a five-line entry.
- The journal form on every read-only view of a posted entry: `transactions.html`, `account-register.html`, the Journal ID popover (`journal-entry.html#popover`), `import-review.html`, `linked-entries.html`, `combine-entries.html`, `correct-imported.html` and `ungroup-entry.html`.
- Shared rules in `docs/DESIGN/screen.css`: the `.cat-steps` block, the `.pk-*` block, and the `.trail-dr`/`.trail-cr` block.
- DESIGN text: `index.html` 5.8 and 5.29, and `design-system-spec.md` § Chart templates ("Long lists", "The picker, a tree"), § Categories (the list) and § Journal entries ("Journal form").

## What changes

1. **Account picker (POLY-240, 241, 260, 261).** The picker is a tree, with one row look at every level and names only.
   - All five top levels are always drawn and opened the same way, with a chevron. Any parent at any depth opens and closes.
   - A top level with nothing the picker offers under it shows no count and opens to one muted line, "No accounts to choose here.", indented one level. The line cannot be chosen, takes no focus and is skipped by the arrow keys.
   - Every name stays on one line and is cut with an ellipsis.
   - On a desktop, in a lines grid, the open list spans from the Account field to the Credit column.
2. **Chart of accounts (POLY-239).** Every level under a top level is indented one step, the first level included. 5010, 6000 and 7000 sit one step under 5000 Expenses.
3. **Journal entry card (POLY-242).** Every debit comes first at the left edge, then every credit, indented. Each side keeps the order it was entered in. Amounts sit in Debit and Credit columns, with no sign.
4. **POLY-258 needs no new wording.** A viewer sees the owner's chart without the controls. This is a logic fix only.

## Picker states (`account-picker.html`)

| State | What it shows |
|---|---|
| `closed` | The closed field holding 4250 Section 1256 contracts, gain or loss, cut with an ellipsis. |
| `open` | Nothing chosen: the five top levels closed, each with its count; focus is in the search field. |
| `deep` | 7410 Homeowners or renters insurance chosen. Its parents are open. Home sits under the held rows (Expenses, Non-deductible expenses), with its accounts below it down to the chosen one. |
| `search` | "util": three matches, each with its path. |
| `number` | "74": matches by number, each with its number shown and marked. |
| `none` | "yacht": `No account matches "yacht".` |
| `focus` | The keyboard on 7450 Misc., a parent that can be chosen, opened with Right. The row has a 2px `--ring` inset. |

## Rules for the builder

- **Names only.**
  - Neither the list nor the closed field shows the account number. This applies to every use of the picker: the review dialog, Split, Group, New journal entry, Under, Move and Bank categories.
  - Search matches a number that starts with the typed text, and such a match shows its number, marked, before the name.
- **Indent, picker.**
  - Each level adds 24px (16px at 760px and below). A top level is level 0 and has no indent.
  - Row order: indent (level × step) → chevron, or a spacer of the same width (24px; 32 × 40px on a phone) → name → count or check.
- **Indent, chart.**
  - The name moves 42px per level (12px on a phone), and the first level gets one step. The number never moves.
  - Build it as `nameIndent(depth + 1, step)` for every row that is not a top level, with `depth` as `view.ts` gives it.
- **Row kinds.**
  - A row that cannot be chosen is semibold, and a press anywhere on it opens or closes it. These are the top levels, the expense groups, and any parent the picker does not offer.
  - A parent that can be chosen is chosen from its name and opens from its chevron button, accessible name "Open 7450 Misc." / "Close 7450 Misc.".
  - A closed parent shows the count of offered accounts under it. The chosen account shows a `--primary` check.
- **Held rows.**
  - An open row that cannot be chosen stays at the top of the list while its own rows scroll (sticky, `top = level × row height`, 36px; 44px on a phone).
  - A 1px `--border` separates the top levels.
  - Levels are told apart by structure (indent, chevron, weight), never by tint.
- **Open at first.**
  - With an account chosen: its parents are open and the rest are closed. Scroll so its parent row sits right under the held rows, with the chosen row below it. If the chosen row would then fall below the list's foot, centre it in the room under the held rows instead.
  - With nothing chosen: every top level is closed and focus is in the search field.
  - `startGroup` (Move) opens that group.
  - A list of 8 or fewer opens as one flat list with paths.
- **Width and placement.**
  - In a lines grid on a desktop (above 760px), the open list's left edge is the Account field's left edge and its right edge is the Credit column's right edge. The drawing makes the grid row the list's positioning box: `left` = the label column + gap (60 + 8px; 52 + 8px in New journal entry), `right` = the remove column + gap (28 + 8px). The closed field keeps its width.
  - Elsewhere the list is at least 352px wide.
  - On a phone it is the field's full width.
  - The list opens below its field. When the room below, which ends at the viewport edge or at a dialog's sticky footer, is less than the room above, it opens above the field instead, at every width. It never covers a dialog's own buttons.
  - When the list's minimum width would pass the page's right edge, its right edge lines up with the field's right edge (Bank categories).
- **Search.**
  - Typing gives one flat list in number order.
  - Each match has its matched text marked, and its path from the group on a second line.
  - The tax treatment sits at the right on a desktop and after the path on a phone.
  - Tree rows carry no tax treatment.
- **Truncation.**
  - Every name, path and closed-field value stays on one line, cut with an ellipsis (`nowrap`, `overflow: hidden` and `text-overflow: ellipsis` on a block box, never a flex container), at every depth and width.
  - The full name is in the row's `title` and is its accessible name. A match's path is in `aria-describedby`.
- **Keyboard and screen reader.**
  - The field is a `combobox` with `aria-haspopup="tree"`, and the list is `role="tree"`.
  - Each row is a `treeitem` with `aria-level`, `aria-expanded` on a parent, and `aria-selected` on a row that can be chosen.
  - Focus stays in the search field and `aria-activedescendant` moves.
  - Keys:
    - Up and Down move through the rows.
    - With the field empty, Right opens a parent or moves into it, and Left closes it or moves to its parent.
    - Enter chooses a row, or opens and closes a row that cannot be chosen. Esc closes the list.
  - A hidden hint (`aria-describedby` on the field) gives the keys.
- **Touch.** Rows are at least 44px tall on a phone.
- **Journal form.**
  - Debits come first, then credits, each side in the order entered.
  - A credit row is indented 24px (16px on a phone).
  - The amount goes in `.trail-dr` or `.trail-cr`: 11ch, right-aligned, no sign.
  - Where a row is narrower than 560px (a phone, the popover), the empty column drops.
  - The New journal entry form keeps the order typed. Stored line numbers, the hash and the exports do not change.
