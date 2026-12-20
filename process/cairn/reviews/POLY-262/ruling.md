# POLY-262 ruling: chart and picker fixes

Read with `design.md` in this folder, layout B (no number in the picker list or its closed field; a number match shows the number; the desktop pop-up's right edge sits under the Credit column). Measured by reading the code at e1fd9a67e; nothing was run.

## 1. Inventory

**The picker, `CategoryPicker.svelte` + `picker.ts`.** Eleven callers. Where each one's items come from decides what the tree can know:

| Caller | Items from | Ancestors that are not offered |
|---|---|---|
| `transactions/LineGrid` (Review and Post), `QuickCategory`, `UngroupDialog`, `CombineDialog`, `CorrectImportDialog`, `accounts/BankView` | `postableAccounts` (`reads.ts`) via `placeByPath` | names only, in `path` |
| `journal/EntryLines` (New journal entry), `journal/AdjustDialog` | `entryAccounts` (`manual-reads.ts`) via `placeByPath` | names only, in `path` |
| `accounts/AddDialog` (Under), `accounts/MoveDialog` (`startGroup`, `dimmed`), `routes/transactions/rules` | the chart read via `placeIn` | full rows with id and `parentId` |

**Read-only views of a posted entry; debit-first applies to all four:** `gl/EntryDetail` (Journal entries card in `gl/JournalTab`, and the account register `routes/general-ledger/accounts/[accountId]`), every block including the struck original and the reversal; `journal/ManualPopover` (live entry and trail); `journal/ImportPopover` (live, original, reversal and trail blocks). **Not applied:** `EntryLines`, `OpeningDialog`, `AdjustDialog` (forms: typed order), `DraftRow` (a draft, not posted), `UngroupDialog`'s leg lines (a preview of entries not yet posted). Exports (`packages/ledger/src/export*.ts`, `lib/export/*`) are not views and do not change.

**Chart tree drawn:** `accounts/CategoriesView` and `entities/TemplatePreview`. `MoveDialog`'s renumber table indents by move depth (`padding-left: depth rem`); it is a plan of a subtree, not the chart, and is out of scope.

## 2. Rules

- **K1 Indent, one place.** `nameIndent` in `accounts/view.ts` is the only chart indent: 0 for a root, `(depth + 1) × step` for every other row, with `depth` as `rowsOf` and TemplatePreview give it. The local `indent` wrappers in CategoriesView (line 72) and TemplatePreview (line 65) go; both call `nameIndent` directly. `INDENT_STEP` stays the one step pair. The number column never moves. Test: `view.test.ts` rows for a root, a direct child, a grandchild, at both steps.
- **K2 Picker step, one place.** The picker's step (24px, 16px at ≤760px) is one exported constant in `picker.ts`; a row's indent is `level × step`. No `rem` per depth in the markup.
- **K3 Tree, one pure function.** `picker.ts` builds the tree from the items alone, so no read changes: a node per item, keyed by its id, and a node per ancestor that is not an item, keyed by group number + its path names. An item whose path + name equals exactly one ancestor key takes that place (7450 Misc. becomes a parent that can be chosen); when two items share that full path, both stay leaves. Nodes sort by their own number, an ancestor-only node by its first descendant's number (text order is tree order). A node's count is the offered items under it. Callers with chart rows (`placeIn`) give the same shape. Test: a name shared by two items under one parent lists both; the parent of an item in no list (1100 Cash and cash equivalents) appears once and cannot be chosen.
- **K4 Tree state.** The open state is one `Set` of node keys. On open: with a value, exactly its ancestors; with none and `startGroup`, that top level; else empty. `isBalanceGroup`, `showBalance`, the `sect` line and the `cap` caption are removed. `isShort` (≤ 8: one flat list with paths), the not-grouped flat list, `clearLabel` (first row), `leadId` and `dimmed` (after the matches, `aria-disabled`, never chosen) keep their behaviour. Test: Move opens on `startGroup`; a value at depth 3 opens on its ancestors with its row active.
- **K5 Search.** Text typed gives one flat list from `matchSpans`, in number order, each with `flatPath`; the open set is kept, not changed, and comes back when the text is cleared. A match on the number alone shows the number (layout B); no other row or the closed field shows one.
- **K6 Accessibility.** Button: `combobox`, `aria-haspopup="tree"`, `aria-expanded`. List: `role="tree"`. Each row: `treeitem` with `aria-level`, `aria-expanded` only on a parent, `aria-selected` only on a row that can be chosen, accessible name = full name. Focus stays in the search field; `aria-activedescendant` names a rendered row id. Keys as design.md lists them; Right and Left act on the tree only with the field empty. A chevron on a parent that can be chosen is its own button, named "Open …"/"Close …". Test: the keyboard path in the design's `focus` state, and that `aria-activedescendant` never names a missing id.
- **K7 Truncation.** Name, path and closed-field text are one line each, cut by CSS on a block box; the row's `title` is the full name. No text is shortened in script.
- **K8 Debit-first, display only.** One exported pure function in `gl/register.ts`, `debitFirst(lines)`: a stable partition, debits then credits, the given order kept within a side. Every view in the K-list of §1 calls it on every block it draws; no view sorts by itself. `gl-reads.ts` `ORDER BY l.entry_id, l.line_no`, stored `line_no`, the hash chain, exports and the forms do not change. Test: a mixed entry D1 C1 D2 C2 shows D1 D2 C1 C2; an export of that entry is byte-equal before and after.
- **K9 Amount columns.** Each amount in its own Debit or Credit column with no sign; `legAmount`'s minus goes, and it is used only by EntryDetail. ManualPopover and ImportPopover use the same column markup.
- **K10 POLY-258.** In `listOf`, a row in a group is a system row when `a.systemKey !== null || a.custodial !== null`, the server's own `own` predicate (`chart.ts:451`), read from fields every reader gets; never from `canRename`, which is `manager && own`. Owner output is unchanged because for a manager `canRename === own`. `CategoriesView`'s lock reads that field, not `canRename`. Test: the same chart read as owner and as viewer gives equal `systemKey` on every row, `isBare` false, and locks only on 4100, 4200 and 7990.

## 3. Data, permission, migration, server read

None changes. Every rule works on fields the reads already return: `systemKey` and `custodial` for every reader, the path names for the tree. No seceng and no backend needed.

## 4. Docs

DESIGN (ux-designer, in hand). ARCH: none; no contract changes.

## Open

- **O1** K3 builds ancestors from path names because the postable and entry reads carry no parent id. Its edges: the shared-full-path case K3 names, and a name that contains " › " (no name check forbids it), which `placeByPath` already splits wrong today. The stronger form is a `parentId` on `PostableAccount` and `EntryAccount` plus the ancestor rows: a server read change, so the lead's call. K3 holds unless the lead rules otherwise.
