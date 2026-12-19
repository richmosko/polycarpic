# POLY-243 design note: five top levels

Owner: ux-designer. **Decided (POLY-243 comments):** 1A Expenses 5000, investment group 5010; 2A "Equity"; 3B short names Investment / Deductible / Non-deductible expenses, Corporation keeps its own. The winning shape is folded into the standing drawings (every chart table and grouped picker); the proposal states below no longer exist. Drawings are proposal states added beside the current ones; the current states stay until the Principal decides, then every state follows the chosen shape.

## Drawings

| State | File#hash | Shows |
|---|---|---|
| Template chart, Trust | `chart-templates.html#five-trust` | Five top rows; 5000/6000/7000 under Expenses |
| Template chart, Corporation, option A | `chart-templates.html#five-corp` | Corporation group names kept under Expenses |
| Template chart, Corporation, option B | `chart-templates.html#five-corp-b` | One set of short names for every template |
| Equity wording, option B | `chart-templates.html#five-capital` | "Equity (Capital)" on the class row |
| New entity › template preview, Corporation | `chart-templates.html#five-preview-corp` | Same shape in the preview; its line reads "under Income and the three expense groups" |
| Add account picker | `chart-templates.html#five-picker` | "Expenses" caption above the three group headers |
| GL balances | `general-ledger.html#chart-five` | Expenses row carries the Expenses total |
| GL balances, Equity (Capital) | `general-ledger.html#chart-five-capital` | Option B on a ledger with balances |
| Balance sheet map, Equity (Capital) | `general-ledger.html#map-five-capital` | Option B on the map's labels and totals |

Every state renders at desktop and at phone width (760px and below). The Expenses row's number cell shows a dash until the Principal picks the number. The architect's options paper (`options.md`) offers two: **Expenses 5000, with the investment group renumbered 5010**, or **Expenses unnumbered, with 5000/6000/7000 kept**. Either one fills the dash; no other drawn line changes. For design, the unnumbered option reads cleaner, because no group number moves and the picker headers and Move's "belongs to 5000" wording stay as they are. The numbered option gives Expenses a number like every other top level. That is a ledger call, and I lean neither way. Every group number the drawings show (chart row, picker header, Add account's Under, Move's wording) is read from the data, never a fixed 5000. Under option 1A the investment group reads 5010, and the drawings are redrawn once the Principal decides. Paths start at the group, which architect-243 confirms is cheap: the recursive path read starts at the four other top levels and the three children of Expenses (options.md @ 06988f9cc).

## 1. How the shape reads

- **Chart of accounts (both tabs).** Five shaded top rows: 1000 Assets, 2000 Liabilities, 3000 Equity, 4000 Income, Expenses. Expenses can be collapsed and has no Add account, because a category has to sit in a group, which sets its tax treatment. The three groups keep their numbers, names, Add account and "never posted to" rule. They sit in a lighter band (`.cat-subgroup`), so they read as one level under Expenses.
- **Expenses total.** On the General Ledger tab the Expenses row shows the sum of the three groups for the period, bold like a class total ($20,331.49 in `#chart-five`). Income minus Expenses equals the Net income computed row ($50,400.00 − $20,331.49 = $30,068.51), so the total checks itself (criterion 4). When the row is collapsed it shows "N accounts", as every closed row does.
- **Pickers (Review and Post, Add account's Under, Move, journal entry, Correct entry, rules).** The headers stay at the tax groups: 3000 Equity, 4000 Income, 5000, 6000, 7000. A non-interactive caption, "EXPENSES", sits above the three expense headers. No extra press, no extra indent, and the header count is still what you press. Why: the Expenses level says nothing about tax, so a header for it costs a press and tells the user nothing.
- **Paths** (register, journal entry, import review, search, the picker's typed list). They start at the tax group: "Non-deductible living expenses › Bills & Utilities › Rent", the same as today. Why: adding "Expenses ›" to every path adds a wrapped line on a phone for no information. Sent to architect-243 as a seam question: the server builds `path` from the root today (`placeByPath`, `EntryAccount.path`). If that cannot be done cheaply, I will draw the full path instead.
- **Balance sheet map.** No change, because income and expense never draw on it. Only the Equity wording reaches it (decision a).
- **Dashboard, Reports, Tax.** Nothing built or drawn totals by expense group today: Reports is a stub, and the Dashboard summary shows assets and liabilities only. When Reports is drawn, an income statement reads Income, then Expenses with its three groups and a total. That is a note for that loop, not a drawing here.

## 2. Wording decisions

**(a) Top-level name: "Equity" or "Equity (Capital)".** Both are industry terms; neither is coined.
- **A, recommended: "Equity".** This is the standard balance-sheet element (GAAP, IFRS, every bookkeeping app). It is the same word for a Person, Household, Trust and Corporation shown side by side, it fits the map's total label and the picker header, and it never wraps on a phone. "Capital" is the term for partnerships and sole proprietors ("partners' capital"), and a trust's books say "principal" or "corpus". The parenthetical would be right for one entity type and odd for the rest.
- **B: "Equity (Capital)"** (`#five-capital`, `#chart-five-capital`, `#map-five-capital`). This appears on the chart row, the picker header, the map total, and the map's computed paths ("Equity (Capital) › Net income"). On a phone the map label is cut short sooner.
- If the Principal wants "capital" visible, a better place is a template-named Equity row, as the expense groups already have, for example "Partners' capital" in a partnership template. No such template exists today.

**(b) Corporation template group names.**
- **A, recommended: keep the Corporation's names under Expenses** (`#five-corp`): Expenses › Operating expenses / Deductible contributions / Non-deductible expenses. All five top levels read the same for every entity type. The difference sits one level down, where it belongs: a corporation's costs (COGS, salaries, rent) are deductible operating expenses, and its return lists charitable contributions on their own line.
- **B: one set of names for every template** (`#five-corp-b`): Investment expenses / Deductible expenses / Non-deductible expenses. This option puts salaries, rent and COGS under "Investment expenses" and leaves "Deductible expenses" holding only charitable gifts, although operating expenses are deductible too. It is misleading for the one entity type whose expenses are mostly deductible.

**Not asked, flagged.** The Principal's wording names the base groups "Investment Expenses, Deductible Expenses and Non-Deductible Expenses". The base templates call them "Investment and income-producing expenses", "Deductible personal and itemized expenses" and "Non-deductible living expenses". The drawings keep the current names; renaming them is a separate wording choice for the lead to raise.

## 3. Does the extra level make anything worse?

- **Chart, desktop:** every category moves one 42px indent step right, and each level below it takes another 42px. That is acceptable at 1280.
- **Chart, phone:** at the specified 40px step, names were squeezed ("Entertainmen/t" broke mid-word, and "Rental property" wrapped beside its count). Inside this issue the phone step drops to 12px a level (rows that have a chevron or its spacer count it inside the step), the same step the deep-chart rule already uses (`chart-deep.css`, account-move). `#chart-five` on a phone shows it fits.
- **Pickers:** no deeper paths and no extra header, by the caption rule above. Nothing gets worse. The architect confirms the picker's group is the root today (`picker.ts`), so the caption rule needs the group taken one level down for expense accounts. Paths need the same (`search.ts`, `reads.ts`), or every path gains "Expenses ›".
- **Today's first-level rule:** under it, the three groups sit flush with Expenses, which is where the shape reads weakest. The lighter band carries the difference until POLY-239 indents the first level. These drawings assume today's rule. With POLY-239, the groups move one step right and every category one more. POLY-240 and POLY-241 (picker indent, multi-level expansion) would revisit the caption; the caption is drawn so it can become a real level there. POLY-242 is not touched.

## DESIGN text that changes once decided (no edits made yet)

- `design-system-spec.md:728`: "A **group** is one of the four top-level numbers" becomes "one of the four numbered levels a category sits under: Income, and the three expense groups under Expenses".
- `:732` "The four groups": add Expenses as a top level that is never posted to, has no Add account and carries the Expenses total.
- `:734` The list: the classes and groups sentence; add the lighter band for groups under Expenses.
- `:735` Empty page line: "add them under the four groups" becomes "add them under Income and the three expense groups".
- `:824` "40px on a phone" becomes 12px a level.
- `:828` The picker, grouped: the Expenses caption, and the rule that paths start at the tax group.
- `index.html:1053` (flow node "the four groups"), `:1072` ("Four groups, fixed"), `:1303` (group names under Expenses).
- The Equity wording, if option B is chosen: spec `:189` and the map section around `:1428`.

The proposal CSS sits at the end of `screen.css`, scoped to `.five-tops`, plus `.combo-cap`.
