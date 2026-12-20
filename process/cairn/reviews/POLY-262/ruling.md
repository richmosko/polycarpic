# POLY-262 ruling: chart and picker fixes

Read with `design.md` in this folder and DESIGN 0.69.0 (d140612c9): names only in the picker list and its closed field, at every use; a number match shows its number, marked, before the name; in a lines grid on a desktop the open list runs from the Account field to the Credit column. Measured by reading the code and the drawings; nothing was run.

## 1. Inventory

**The picker, `CategoryPicker.svelte` + `picker.ts`.** Eleven callers. Where each one's items come from decides what the tree can know:

| Caller | Items from | Parents not offered, today |
|---|---|---|
| `transactions/LineGrid` (Review and Post), `QuickCategory`, `UngroupDialog`, `CombineDialog`, `CorrectImportDialog` | `postableAccounts` (`reads.ts`) via `reviewList`, `placeByPath` | names only, in `path` (§3 adds ids) |
| `journal/EntryLines` (New journal entry), `journal/AdjustDialog` | `entryAccounts` (`manual-reads.ts`) via `placeByPath` | rows present, no `parentId` (§3 adds it) |
| `accounts/AddDialog` (Under), `accounts/MoveDialog` (`startGroup`, `dimmed`), `routes/transactions/rules` and its `accounts/BankView` | the chart read via `placeIn` | full rows with id and `parentId` |

**Read-only views of a posted entry; debit-first applies to all four:** `gl/EntryDetail` (Journal entries card in `gl/JournalTab`, and the account register `routes/general-ledger/accounts/[accountId]`), every block including the struck original and the reversal; `journal/ManualPopover` (live entry and trail); `journal/ImportPopover` (live, original, reversal and trail blocks). **Not applied:** `EntryLines`, `OpeningDialog`, `AdjustDialog` (forms: typed order), `DraftRow` (a draft, not posted), `UngroupDialog`'s leg lines (a preview of entries not yet posted). Exports (`packages/ledger/src/export*.ts`, `lib/export/*`) are not views and do not change.

**Chart tree drawn:** `accounts/CategoriesView` and `entities/TemplatePreview`. `MoveDialog`'s renumber table indents by move depth (`padding-left: depth rem`); it is a plan of a subtree, not the chart, and is out of scope.

## 2. Rules

- **K1 Indent, one place.** `nameIndent` in `accounts/view.ts` is the only chart indent: 0 for a root, `(depth + 1) × step` for every other row, with `depth` as `rowsOf` and TemplatePreview give it. The local `indent` wrappers in CategoriesView (line 72) and TemplatePreview (line 65) go; both call `nameIndent` directly. `INDENT_STEP` stays the one step pair. The number column never moves. Test: `view.test.ts` rows for a root, a direct child, a grandchild, at both steps.
- **K2 Picker step, one place.** The picker's step (24px, 16px at ≤760px) is one exported constant in `picker.ts`; a row's indent is `level × step`. No `rem` per depth in the markup.
- **K3 Tree from ids, one pure function.** `picker.ts` builds the tree from ids and `parentId` only, never from path names: a node per offered item and per parent row given (§3), keyed by id, children under their `parentId`. A row whose `parentId` is not among the rows sits directly under its group node (keyed by `group.number`); the three expense groups sit under one Expenses top level. A parent row that is not offered cannot be chosen; an offered item with offered children (7450 Misc.) is a parent that can be chosen. Nodes sort by number. A node's count is the offered items under it. `placeIn` callers pass the same shape from chart rows. `path` strings stay for display (search matches, legs) and decide nothing. Test: two items with the same name under one parent both list; 1100 Cash and cash equivalents appears once, unchoosable; a name containing " › " nests by its id.
- **K4 Tree state.** The open state is one `Set` of node keys. On open: with a value, exactly its ancestors; with none and `startGroup`, that top level; else empty. `isBalanceGroup`, `showBalance`, the `sect` line and the `cap` caption are removed. `isShort` (≤ 8: one flat list with paths), the not-grouped flat list, `clearLabel` (first row), `leadId` and `dimmed` (after the matches, `aria-disabled`, never chosen) keep their behaviour. The scroll on open follows design.md "Open at first" (the chosen row's parent right under the held rows; centred when the chosen row would fall below the foot). Test: Move opens on `startGroup`; a value at depth 3 opens on its ancestors with its row active and on screen.
- **K5 Search.** Text typed gives one flat list from `matchSpans`, in number order, each with `flatPath`; the open set is kept, not changed, and comes back when the text is cleared. A match shows its number, marked, before the name only when the number matched; no tree row and no closed field shows one, at any of the 11 users.
- **K12 Width.** The widened list is the caller's choice, not the picker's logic: `CategoryPicker` takes one prop that drops `relative` from its root so the caller's grid row is the positioning box, and the caller passes the `left`/`right` design.md gives through `popClass`. Only the lines grids use it: `LineGrid` (in `ReviewDialog`, `CombineDialog`, `CorrectImportDialog`) and `EntryLines`. `fitInBox` still keeps the list in the viewport. Test: at 1280 the list's left edge equals the Account field's and its right edge the Credit column's; at 390 it equals the field's width.
- **K6 Accessibility.** Button: `combobox`, `aria-haspopup="tree"`, `aria-expanded`. List: `role="tree"`. Each row: `treeitem` with `aria-level`, `aria-expanded` only on a parent, `aria-selected` only on a row that can be chosen, accessible name = full name. Focus stays in the search field; `aria-activedescendant` names a rendered row id. Keys as design.md lists them; Right and Left act on the tree only with the field empty. A chevron on a parent that can be chosen is its own button, named "Open …"/"Close …". Test: the keyboard path in the design's `focus` state, and that `aria-activedescendant` never names a missing id.
- **K7 Truncation.** Name, path and closed-field text are one line each, cut by CSS on a block box; the row's `title` is the full name. No text is shortened in script.
- **K8 Debit-first, display only.** One exported pure function in `gl/register.ts`, `debitFirst(lines)`: a stable partition, debits then credits, the given order kept within a side. Every view in the K-list of §1 calls it on every block it draws; no view sorts by itself. `gl-reads.ts` `ORDER BY l.entry_id, l.line_no`, stored `line_no`, the hash chain, exports and the forms do not change. Test: a mixed entry D1 C1 D2 C2 shows D1 D2 C1 C2; an export of that entry is byte-equal before and after.
- **K9 Amount columns.** Each amount in its own Debit or Credit column with no sign; `legAmount`'s minus goes, and it is used only by EntryDetail. ManualPopover and ImportPopover use the same column markup.
- **K10 POLY-258.** In `listOf`, a row in a group is a system row when `a.systemKey !== null || a.custodial !== null`, the server's own `own` predicate (`chart.ts:451`), read from fields every reader gets; never from `canRename`, which is `manager && own`. Owner output is unchanged because for a manager `canRename === own`. `CategoriesView`'s lock reads that field, not `canRename`. Test: the same chart read as owner and as viewer gives equal `systemKey` on every row, `isBare` false, and locks only on 4100, 4200 and 7990.

- **K11 Reads disclose nothing new.** The added rows and fields come from the same `tree(entityId)` CTE (`entity_id = $entityId` at both levels), in the same transaction and under the same role and row-level security as the rows returned today, behind the same `manager` gate; their names are already in today's `path` strings. Test (backend, against the database): for entity A, `pickerParents` and both reads hold no id of entity B's accounts; `reviewList` for a viewer gives `accounts` and `accountParents` both `[]`; `postableAccounts`' id set is equal before and after for the same chart.

Lead rulings made during the build, counted here:

- **K13 No number on a tree row.** A tree row's text, `title`, accessible name and chevron label ("Open …"/"Close …") carry the name, never the number; a closed parent's accessible name adds its count.
- **K14 Muted from the server's predicate.** A chart row is muted when it is inactive, or a balance-sheet row with a stored system key or a custodial account; `muted` and the lock never read `canRename`, so a viewer sees muted rows and locks exactly where an owner does.
- **K15 Five top levels always.** Assets, Liabilities, Equity, Income and Expenses are always drawn and open and close alike; one with nothing to choose opens to one muted line that cannot be chosen and is no parent.
- **K16 Placement.** A list that would pass the page's right edge aligns to its field's right edge; a list never covers a dialog's sticky footer (the room below a field ends at the footer's top).

## 3. Data, permission, migration, server read

Two server reads change. No migration, no grant, no policy, no write check.

| Read | File | Change |
|---|---|---|
| `postableAccounts` | `packages/ledger/src/reads.ts` | adds `parentId` (from `tree.parent_id`) to `PostableAccount`. Its row set and predicate do **not** change: `posting/src/write.ts:125`, `posting/src/bank-categories.ts:102` and `ledger/src/chart.ts:410` use it as the postable check. |
| new `pickerParents(tx, entityId)` | `packages/ledger/src/reads.ts` | every ancestor of a postable row that is not itself postable and not a root: `id, parentId, number, name, groupNumber, groupName, depth`, from the same `tree` CTE. Returned beside `accounts` as `ReviewList.accountParents: manager ? … : []` (`packages/posting/src/list.ts` `reviewList`, type in `posting/src/checks.ts`). Never merged into `accounts`, whose client users treat it as the choosable set. |
| `entryAccounts` | `packages/ledger/src/manual-reads.ts` | adds `parentId` to `EntryAccount` (`ledger/src/chart-types.ts`, `EntryAccountDTO` in `posting/src/checks.ts`). Its rows already include every non-root ancestor, with `takes` saying whether it takes postings; no row is added. Its other callers (`routes/general-ledger`, `routes/custodial-accounts`) get the field and keep their gates. |

Of the 11 picker users: LineGrid, QuickCategory, UngroupDialog, CombineDialog and CorrectImportDialog take `accounts` + `accountParents`; EntryLines and AdjustDialog take `entryAccounts` with `takes !== 'yes'` rows as parents; AddDialog, MoveDialog and the rules page (with BankView) already have chart rows with `parentId` and need no read change. The `systemKey`/`custodial` fields K10 uses are already returned to every reader.

## 4. Docs

DESIGN 0.69.0 (ux-designer, landed). ARCH: the `PostableAccount`/`EntryAccount` wire shapes gain `parentId` and `ReviewList` gains `accountParents`. ARCH 1.72.1 records them (the hand-entry row and the Postable accounts rule).

## 5. Debit-first by screen

Rule: a read-only view of a posted entry is debit-first; an editable form and a preview of an entry not yet posted keep entered order. The drawings at d140612c9 change only posted-entry popovers and expanded rows, so they follow the rule.

| Screen (drawing) | Part | Component | Posted, read-only | Debit-first |
|---|---|---|---|---|
| Transactions › Posted (`transactions`) | Journal ID popover | `ImportPopover`, `ManualPopover` | yes | yes |
| Transactions (`transactions`) | expanded posted row (`je-expand`) | none in the app today: Posted opens the popover | yes | yes, if built |
| Review (`import-review`) | posted-entry popover | `ImportPopover` | yes | yes |
| Review (`import-review`) | draft rows | `DraftRow` | no, not posted | no |
| General Ledger › Journal entries; account register (`general-ledger`, `account-register`) | expanded entry, every block | `EntryDetail` | yes | yes |
| Linked entries (`linked-entries`) | adjust and opening popovers | `ManualPopover` | yes | yes |
| Linked entries | Adjust balance, Set opening balance | `AdjustDialog`, `OpeningDialog` | no, forms | no |
| Combine (`combine-entries`) | done, original and viewer popovers | `ImportPopover` | yes | yes |
| Combine | the dialog's lines | `CombineDialog` → `LineGrid` | no, form | no |
| Correct (`correct-imported`) | every popover, the original included | `ImportPopover` | yes | yes |
| Correct | the dialog's lines | `CorrectImportDialog` → `LineGrid` | no, form | no |
| Ungroup (`ungroup-entry`) | every popover, the original included | `ImportPopover` | yes | yes |
| Ungroup | each new entry's legs (`ug-entry-legs`) | `UngroupDialog` | no, preview | no |
| New journal entry (`journal-entry`) | posted popovers | `ManualPopover` | yes | yes |
| New journal entry | the lines | `EntryLines` | no, form | no |

Neither the Combine dialog nor the Correct dialog draws the posted original's legs in the dialog; the original shows only in its popover, which is debit-first.

## Open

None.
