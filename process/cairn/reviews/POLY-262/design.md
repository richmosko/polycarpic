# POLY-262 design: the account picker, the chart indent, the journal entry card

Drawings: `docs/DESIGN/styled-screens/account-picker.html` (new, 14 states), `general-ledger.html` `#chart` and `#journal-lines` (new state), and the shared rules in `docs/DESIGN/screen.css` (the `.cat-steps` block, the `.pk-*` block, the `.trail-dr`/`.trail-cr` block). Every state renders at 1280 and at 390 from the same markup.

## What changes

1. **Account picker (POLY-240, 241, 260, 261).** The grouped picker becomes a tree with one row look at every level. All five top levels, Assets, Liabilities, Equity, Income and Expenses, are drawn and opened the same way, with a chevron. The balance-sheet line with Show and the Expenses caption go away. Any parent at any depth opens and closes.
2. **Chart of accounts (POLY-239).** Every level under a top level is indented one step, the first level included. The three tax groups (5010, 6000, 7000) are indented one step under 5000 Expenses, so they read as its children.
3. **Journal entry card (POLY-242).** Every debit comes first at the left edge, then every credit, indented one step. Within each side the lines keep the order they were entered in. Each amount sits in its own Debit or Credit column, with no minus sign.
4. **POLY-258 needs no new wording.** A viewer sees the owner's chart, minus the controls: no "start empty" line when the chart holds accounts, and a lock only where an owner sees one. That is a logic fix only.

## Picker states (`account-picker.html`, prefix `a-` or `b-`)

| State | What it shows |
|---|---|
| `closed` | The closed field holding 4250 Section 1256 contracts, gain or loss, cut with an ellipsis. |
| `open` | Nothing chosen: the five top levels closed, each with its count; focus is in the search field. |
| `deep` | 7410 Homeowners or renters insurance chosen. Its ancestors are open, everything else is closed, and the list is scrolled so its row sits mid-list with its check. |
| `search` | "util": three matches, each with its path. |
| `number` | "74": matches by number. |
| `none` | "yacht": `No account matches "yacht".` |
| `focus` | The keyboard on 7450 Misc., a parent that can be chosen, opened with Right. The row has a 2px `--ring` inset. |

## Rules for the builder

- **Indent, picker.** Each level adds 24px (16px at 760px and below). A top level is level 0 and has no indent. Per row: [A only: the number column, 9ch, so every number keeps one left edge] → indent (level × step) → chevron or a spacer of the same width (24px; 32 × 40px on a phone) → name → count or check.
- **Indent, chart.** The name moves 42px per level (12px on a phone), and the first level gets one step. An account directly under a top level gets one step, its children two. The number never moves. Build: `nameIndent(depth + 1, step)` for every row that is not a top level, with `depth` as `view.ts` gives it. Where a row has no chevron and no spacer and its neighbours have one, add 32px.
- **Row kinds, picker.** A row that cannot be chosen is semibold, and a press anywhere on it opens or closes it. Such rows are the top levels, the expense groups, and any parent the picker does not offer (for example 1100 Cash and cash equivalents). A parent that can be chosen (7450 Misc., 4400 Interest) is chosen by a press on its name and opens only from its chevron button, accessible name "Open 7450 Misc." / "Close 7450 Misc.". A closed parent shows the count of accounts the picker offers under it. The chosen account shows a `--primary` check at the row's end. The rule comes from fields the app holds: offered or not, and has offered descendants or not.
- **What stays at the top.** An open row that cannot be chosen stays at the top of the list while its own rows scroll under it (sticky, `top = level × row height`). Rows at different levels stack. A 1px `--border` separates the top levels. Levels are told apart by indent, chevron and weight, never by tint.
- **Open at first.** With an account chosen, its ancestors are open, every other parent is closed, its row is scrolled to the middle of the list and it is the active row. With nothing chosen, every top level is closed and focus is in the search field. `startGroup` (Move) opens that group. A picker that offers 8 accounts or fewer opens as one flat list with paths, as it does now.
- **Search.** Typing replaces the tree with one flat list of matches, in number order. A match is a word of the name that starts with the text, or a number that starts with it. Each match has the matched text marked and, on a second line, its path from its group (an expense path never starts with Expenses). The tax treatment sits at the right on a desktop and after the path on a phone. No match: `No account matches "<text>".`
- **Truncation.** Every name, path and closed-field value stays on one line and is cut with an ellipsis (`white-space: nowrap; overflow: hidden; text-overflow: ellipsis` on a block box, never on a flex container). This holds at every depth and at both widths. Nothing in the list wraps. The full name goes in the row's `title` (pointer) and is the row's accessible name. CSS cuts only what is drawn, so a screen reader hears the whole name. A match's path is in `aria-describedby`.
- **Tax treatment in the tree.** Tree rows carry no tax-treatment column, because the group already names the treatment class and a column takes the name's room. The treatment shows on search matches. *(Judgment call; see the bubble-up.)*
- **Keyboard and screen reader.** The field is a `combobox` with `aria-haspopup="tree"`. The list is `role="tree"`. Each row is a `treeitem` with `aria-level`, `aria-expanded` on a parent, and `aria-selected` on a row that can be chosen. Focus stays in the search field and `aria-activedescendant` moves:
  - Up and Down move through the rows.
  - With the search field empty, Right opens a closed parent, or on an open one moves to its first child, and Left closes an open parent, or moves to the parent. With text typed, Right and Left move the caret, which is safe because the list is then flat.
  - Enter chooses a row that can be chosen, or opens and closes one that cannot. Esc closes the list.
  - A hidden hint on the search field (`aria-describedby`) gives these keys.
  - When a parent opens or closes, the screen reader announces it through `aria-expanded` on the active row.
- **Touch.** Rows are at least 44px tall on a phone, and a chevron's target is 32 × 40px.
- **Journal entry card.** Debits come first, then credits, each side in the order entered. A credit row is indented 24px (16px on a phone). The amount goes in `.trail-dr` or `.trail-cr` (11ch, right-aligned, no sign). On a phone the empty column drops, so each line keeps one amount at its right edge. This form holds in every read-only view of a posted entry (`.correction-trail`). The New journal entry form keeps the order typed. Stored line numbers, the hash and the exports do not change.

## Picker list: with numbers (A) or without them (B)

**A, numbers shown.** Every row starts with its number in a fixed 9ch column, so numbers keep one left edge as they do in the Chart of accounts. The closed field shows "4250 Section 1256 contracts…". The cost: about 80px of every row on a phone, more once deep numbers like 1400-001-001-001 appear, since the column widens to its longest number. At 390px a level-3 name keeps about 90px, so most names are cut (`a-deep` at 390).

**B, numbers left out.** The list and the closed field show names only, which matches how every leg path already reads in the dialog ("Assets › … › Bank Y checking"). Search by number still works, and a match found by its number shows that number, marked, so the reason it matched is visible (`b-number`). The number stays on the Chart of accounts and in the general ledger.

**Recommendation: B.** With hundreds of categories, long security and account names, and use on a phone, the name is what people pick by and what the narrow window must keep. Typing the number still reaches any account.
