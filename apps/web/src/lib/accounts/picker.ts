// The grouped picker's logic (ruling §5; DESIGN § Chart templates, "The picker, grouped"). Pure. An item that carries its group
// (the class root's or category group's number and stored name), its depth below that root and the names between them can be
// listed under a header; with text typed, every match is one flat list with its path.
import { byNumber, isMatch } from './view';

/** `cap`: the top level the group sits under when it is not one itself (the three expense groups under Expenses), drawn as a caption above them. */
export type PickerGroup = { number: string; name: string; cap?: string };
/** What the grouped picker needs of an item. `depth`: 0 directly under the root, -1 for the root itself; `trail`: the names between the root and the item. */
export type Groupable = { id: string; number: string; name: string; group?: PickerGroup; depth?: number; trail?: string };

/** A picker that offers this many accounts or fewer opens unfolded: no headers, every account in number order with its path (DESIGN "The picker, grouped"). */
export const UNFOLD_AT_MOST = 8;

/** True when the list is short enough to open unfolded. The count is what the picker offers, after its own exclusions. */
export const isShort = (items: readonly Groupable[]): boolean => items.length <= UNFOLD_AT_MOST;

/** The balance-sheet groups the picker folds into one line, "Assets and Liabilities: <n> accounts, show". */
export const isBalanceGroup = (g: PickerGroup): boolean => g.number === '1000' || g.number === '2000';

/** Grouped only when every item carries its group: a list built without the picker data stays flat, as before. */
export const isGrouped = (items: readonly Groupable[]): boolean => items.length > 0 && items.every((i) => i.group !== undefined);

/** A match's path in the flat list: "5010 Investment expenses › Fiduciary fees". */
// A group's own root row has no path: a path never repeats the row's own name (DESIGN § Chart templates).
export const flatPath = (it: Groupable & { number?: string }): string => (it.group && it.number !== it.group.number ? [`${it.group.number} ${it.group.name}`, it.trail].filter(Boolean).join(' › ') : '');

export type Entry<T extends Groupable> =
  | { kind: 'sect'; key: string; count: number }
  | { kind: 'grp'; key: string; group: PickerGroup; count: number; open: boolean; /** The caption drawn above this header: the first group under its top level. Not a line of the keyboard order. */ cap?: string }
  | { kind: 'opt'; key: string; item: T; depth: number; path: string };

/**
 * The lines of the open list, in keyboard order. Nothing typed, a short list is flat as when typed; a longer one: the balance-sheet line (until shown), then a header per group in
 * number order, an open group's accounts under it in number order. Typed: one flat list of the matches, each with its path.
 */
export function entries<T extends Groupable>(items: readonly T[], o: { query: string; open: ReadonlySet<string>; showBalance: boolean }): Entry<T>[] {
  // Typed: a word of the name starts with the text, as in Find, or the number starts with it.
  // Short (8 or fewer): the same flat list with nothing typed, every account (POLY-235).
  if (o.query.trim() || isShort(items)) return items.filter((i) => !o.query.trim() || isMatch(i, o.query)).sort(byNumber).map((item) => ({ kind: 'opt', key: item.id, item, depth: 0, path: flatPath(item) }));
  const groups = new Map<string, { group: PickerGroup; items: T[] }>();
  for (const it of items) {
    const g = it.group!;
    const slot = groups.get(g.number) ?? groups.set(g.number, { group: g, items: [] }).get(g.number)!;
    slot.items.push(it);
  }
  const ordered = [...groups.values()].sort((a, b) => byNumber(a.group, b.group));
  const out: Entry<T>[] = [];
  const folded = ordered.filter((g) => isBalanceGroup(g.group));
  if (folded.length > 0 && !o.showBalance) out.push({ kind: 'sect', key: 'sect', count: folded.reduce((n, g) => n + g.items.length, 0) });
  let capped: string | undefined;
  for (const g of ordered) {
    if (isBalanceGroup(g.group) && !o.showBalance) continue;
    const open = o.open.has(g.group.number);
    const cap = g.group.cap !== undefined && g.group.cap !== capped ? g.group.cap : undefined;
    capped = g.group.cap;
    out.push({ kind: 'grp', key: `g${g.group.number}`, group: g.group, count: g.items.length, open, ...(cap !== undefined ? { cap } : {}) });
    if (open) for (const item of [...g.items].sort(byNumber)) out.push({ kind: 'opt', key: item.id, item, depth: Math.max(item.depth ?? 0, 0), path: '' });
  }
  return out;
}

/** What the list opens on: the current value's group open, and the balance-sheet groups shown when the value is in one. */
export function startOpen(items: readonly Groupable[], value: string | null): { open: Set<string>; showBalance: boolean } {
  const g = items.find((i) => i.id === value)?.group;
  return { open: new Set(g ? [g.number] : []), showBalance: g ? isBalanceGroup(g) : false };
}

/**
 * Where an account's place starts (DESIGN § Five top levels): at the first row of its chain, root first, that carries a group, so a category's
 * group is its tax group, never Expenses above it; at the root when no row does (the balance-sheet classes). An index into `chain`.
 */
export const groupStart = (chain: readonly { group?: string | null }[]): number => Math.max(0, chain.findIndex((r) => !!r.group));

/** An account's group, depth and trail from a chart's rows (each knows its parent and its group): for the pickers built from a chart read. */
export function placeIn<T extends { id: string; parentId: string | null; number: string; name: string; group?: string | null }>(rows: readonly T[], a: T): Required<Pick<Groupable, 'group' | 'depth' | 'trail'>> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const chain: T[] = [a];
  for (let p = a.parentId ? byId.get(a.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) chain.unshift(p);
  const at = groupStart(chain);
  const top = chain[at]!;
  const group: PickerGroup = at > 0 ? { number: top.number, name: top.name, cap: chain[0]!.name } : { number: top.number, name: top.name };
  return { group, depth: chain.length - 2 - at, trail: chain.slice(at + 1, -1).map((p) => p.name).join(' › ') };
}

/** The caption over the expense groups where a server read gives no Expenses row (its paths start at the group). */
export const EXPENSES_CAP = 'Expenses';

/** The same from the picker data a server read gives (`groupNumber`, `groupName`, `depth` with the group at 0) and the account's path from its group, itself included. */
export function placeByPath(a: { groupNumber: string; groupName: string; depth: number; path: string; class?: string }): Required<Pick<Groupable, 'group' | 'depth' | 'trail'>> {
  const names = a.path.split(' › ');
  const group: PickerGroup = a.class === 'expense' ? { number: a.groupNumber, name: a.groupName, cap: EXPENSES_CAP } : { number: a.groupNumber, name: a.groupName };
  return { group, depth: a.depth - 1, trail: names.slice(1, -1).join(' › ') };
}
