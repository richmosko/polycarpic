# POLY-262 test seam (qa-engineer)

What the red tests import and assert on. Builders build to these names; a change of name or shape is settled with qa-engineer by message before the build lands. Read with `ruling.md` (K1 to K11) and `design.md` (layout B).

## Web, pure (`apps/web/src/lib/accounts/picker.ts`) — `picker-tree.test.ts`

- `PICKER_STEP = { wide: 24, phone: 16 } as const`; `pickerIndent(level, step) = level × step` (K2). A top level is level 0.
- `type TreeRow = { id: string; parentId: string | null; number: string; name: string; group: PickerGroup }`. `PickerItem` gains `parentId` (every builder of items sets it; null only for a row with no parent among the rows).
- `pickerTree<T extends TreeRow>(items: readonly T[], parents: readonly TreeRow[]): PickerNode<T>[]` returns the top levels (K3).
  - `PickerNode<T> = { key: string; number: string; name: string; item: T | null; children: PickerNode<T>[]; count: number }`. `item` null = cannot be chosen.
  - Keys: a row's `id`; a group node `g${group.number}`; the one Expenses top level `EXPENSES_KEY` (exported; its name is `EXPENSES_CAP`), holding every group that has `cap`.
  - A row whose `parentId` is not among items ∪ parents sits under its group node. A row whose `number === group.number` is the group node itself (chosen when offered: Move's "The group itself").
  - Sorted by number at every level (Expenses sorts at its lowest group). `count` = offered items under the node, itself excluded. A parent given twice (in items and parents) is one node, choosable.
- Always five top levels (lead ruling 2026-12-20): `g1000` Assets, `g2000` Liabilities, `g3000` Equity, `g4000` Income, `EXPENSES_KEY`, each drawn when no item sits under it (count 0); a lower node with no offered item under it is dropped.
- `visibleLines<T>(tree, open: ReadonlySet<string>): TreeLine<T>[]`, keyboard order; descends only into open keys. `TreeLine<T> = { key; level; node: PickerNode<T>; parent: boolean; open: boolean; choosable: boolean; empty?: true }`. An open top level with no children gives one line `{ key: '<top key>:empty', level: 1, parent: false, open: false, choosable: false, empty: true }` ("No accounts to choose here.", muted).
- `startOpenKeys(tree, value: string | null, startGroup: string | null): Set<string>` (K4): value found → exactly its ancestors' keys; else `startGroup` (a group number) → that node's key and its ancestors; else empty.
- `treeArrow(lines, open, activeKey, dir: 'right' | 'left'): { open: Set<string>; active: string }` (K6): right on a closed parent opens it, on an open parent moves to its first child, on a leaf does nothing; left on an open parent closes it, else moves to its parent; a top level stays.
- Search (K5): `searchItems(items, query): T[]` = matches by `matchSpans`, number order; `showsNumber(item, query)`: true only when the match is on the number alone. `flatPath` drops the group number (layout B, `account-picker.html` #search): `Non-deductible expenses › Home`. `isShort`, `isGrouped`, `leadFirst` keep their behaviour.
- Removed (asserted absent from the module's exports): `isBalanceGroup`, `entries`, `startOpen`.

## Web, chart (`apps/web/src/lib/accounts/view.ts`) — `view.test.ts`

- `nameIndent(row: { parentId: string | null; depth: number }, step: number)`: 0 for a root, `(depth + 1) × step` otherwise, `depth` as `rowsOf` gives it (K1). CategoriesView and TemplatePreview call it directly (static check: no local `indent` wrapper).
- `listOf`: in a group, `systemKey` is set iff `a.systemKey !== null || a.custodial !== null` (K10). `lockOf(a): 'legacy' | 'gains' | null` exported from `view.ts`, read from `systemKey` only; CategoriesView's lock calls it. `isMutedRow(a): boolean` exported from `view.ts` (lead ruling 2026-12-20): inactive, or a balance-sheet row under a root that is the books' own (`storedKey`) or custodial; never `canRename`; CategoriesView calls it.

## Web, journal (`apps/web/src/lib/gl/register.ts`) — `register.test.ts`, `debit-first.static.test.ts`

- `debitFirst<L extends { side: 'debit' | 'credit' }>(lines: readonly L[]): L[]`, stable partition (K8). `legAmount` drops the minus (K9).
- Static: `gl/EntryDetail.svelte`, `journal/ManualPopover.svelte`, `journal/ImportPopover.svelte` each call `debitFirst(` and draw `trail-dr` and `trail-cr`; `legAmount` is imported only by EntryDetail.

## Web, markup — `category-picker.ssr.test.ts`, e2e `picker-tree.spec.ts`, `journal-form.spec.ts`

- Button: `role="combobox"`, `aria-haspopup="tree"`, `aria-expanded`, `aria-controls="${id}-list"`. Closed value: `data-testid="pk-value"`, a `block truncate` box (never display flex) with `title` = the full name (lead ruling, POLY-261), holding the name only (no number).
- List: `<ul role="tree" id="${id}-list" aria-label={listLabel}>` (names kept: "Accounts", "Categories and accounts", "Account, line N"). Row: `<li role="treeitem" id="${id}-node-${key}" aria-level={level + 1} aria-label=<full name>>` (an `aria-label`, so a parent's name never takes its children's text; lead ruling 2026-12-20: the full name, plus ", N accounts" on a closed parent, never a number), `aria-expanded` only on a parent, `aria-selected` only on a choosable row, `title` = full name. Name: `data-testid="pk-name"`, a block box with class `truncate`. Chevron of a choosable parent: a button named `Open <name>` / `Close <name>`, no number (lead ruling 2026-12-20). Number on a number match: `data-testid="pk-number"`. Search field: `aria-activedescendant` = the active row's `id`, never a missing one.
- Journal views: each leg is a `.trail-row`; a credit row also carries `trail-row-cr`; the account cell is `data-testid="leg-acct"` (the indent is measured on it: 24px, 16px at 390); amounts sit in `.trail-dr` / `.trail-cr`, no sign.
- Old pins moved to the tree in this commit: every account-picker `getByRole('option')` in the e2e specs is now `treeitem`, `listbox` is `tree`, and names drop the number; `picker.test.ts` lost its `entries`/`startOpen` cases; chart-templates.spec.ts's two picker tests now read the tree.

## Server (`packages/ledger/src/reads.ts`, `packages/posting/src/list.ts`) — `tests/db/picker-reads.test.ts`

- `PostableAccount.parentId` and `EntryAccount.parentId` = stored `parent_id`. `pickerParents(tx, entityId)` exported from `@poly/ledger`: `{ id, parentId, number, name, groupNumber, groupName, depth }[]`. `ReviewList.accountParents`: `pickerParents` for a manager, `[]` otherwise (K11).
