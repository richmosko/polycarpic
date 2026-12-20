// The account picker as a tree (POLY-262 ruling K2 to K6; DESIGN § Chart templates, "The picker, a tree"). Pure. The tree is built from ids and
// `parentId` only, never from path names; a path string is for display and decides nothing.
import { byNumber, isMatch, matchSpans } from './view';

export { leadFirst } from './view';

/** `cap`: the top level the group sits under when it is not one itself (the three expense groups under Expenses). */
export type PickerGroup = { number: string; name: string; cap?: string };
/** What the picker needs of an item. `depth`: 0 directly under the group, -1 for the group row itself; `trail`: the names between the group and the item. */
export type Groupable = { id: string; number: string; name: string; parentId?: string | null; group?: PickerGroup; depth?: number; trail?: string };
/** A row of the tree: an offered item or a parent row given beside them (a chart row, or a server read's `accountParents`). */
export type TreeRow = { id: string; parentId: string | null; number: string; name: string; group: PickerGroup };

/** The picker's indent step (K2): 24px a level on a desktop, 16px at 760px and below. A top level is level 0. */
export const PICKER_STEP = { wide: 24, phone: 16 } as const;
export const pickerIndent = (level: number, step: number): number => Math.max(0, level) * step;

/** The scroll cues (DESIGN "The picker, a tree"): a shadow at the foot while rows lie below, and at the top while rows lie above. */
export const scrollCues = (scrollTop: number, clientHeight: number, scrollHeight: number): { below: boolean; above: boolean } => ({ below: scrollTop + clientHeight < scrollHeight - 1, above: scrollTop > 0 });

/** A picker that offers this many accounts or fewer opens as one flat list with paths (DESIGN "The picker, a tree"). */
export const UNFOLD_AT_MOST = 8;
export const isShort = (items: readonly Groupable[]): boolean => items.length <= UNFOLD_AT_MOST;

/** A tree only when every item carries its group: a list built without the picker data stays flat, as before. */
export const isGrouped = (items: readonly Groupable[]): boolean => items.length > 0 && items.every((i) => i.group !== undefined);

/** A match's path in the flat list, names only (layout B): "Investment expenses › Fiduciary fees". A group's own row has none. */
export const flatPath = (it: Groupable): string => (it.group && it.number !== it.group.number ? [it.group.name, it.trail].filter(Boolean).join(' › ') : '');

/** The one Expenses top level the expense groups sit under where no Expenses row is given (a server read's paths start at the group). */
export const EXPENSES_CAP = 'Expenses';
export const EXPENSES_KEY = 'expenses';

/** The five top levels, drawn even when nothing under one can be chosen; a row of the data gives its stored name when there is one. */
const TOP_LEVELS = [
  { key: 'g1000', number: '1000', name: 'Assets' },
  { key: 'g2000', number: '2000', name: 'Liabilities' },
  { key: 'g3000', number: '3000', name: 'Equity' },
  { key: 'g4000', number: '4000', name: 'Income' },
  { key: EXPENSES_KEY, number: '', name: EXPENSES_CAP },
] as const;
const TOP_KEYS = new Set<string>(TOP_LEVELS.map((t) => t.key));

export type PickerNode<T> = { key: string; number: string; name: string; item: T | null; children: PickerNode<T>[]; count: number };

const groupKey = (number: string) => `g${number}`;

/**
 * The tree (K3): a node per offered item and per parent row, keyed by id; a row whose `number` is its group's number is the group node itself
 * (`g<number>`), and a row whose parent is not among the rows sits under its group node. Every group with a `cap` sits under the one Expenses top
 * level. A node that is not offered and has nothing offered under it is left out. Sorted by number at every level; `count` is the offered items
 * under a node, itself excluded.
 */
export function pickerTree<T extends TreeRow>(items: readonly T[], parents: readonly TreeRow[]): PickerNode<T>[] {
  const offered = new Map(items.map((i) => [i.id, i]));
  const rows = new Map<string, TreeRow>();
  for (const p of parents) rows.set(p.id, p);
  for (const i of items) rows.set(i.id, i);
  // A group's cap is known from any row in it (a server read's parent rows carry the number and name only).
  const groups = new Map<string, PickerGroup>();
  for (const r of rows.values()) {
    const g = groups.get(r.group.number);
    if (!g || (g.cap === undefined && r.group.cap !== undefined)) groups.set(r.group.number, r.group);
  }
  const groupOf = (r: TreeRow) => groups.get(r.group.number)!;
  const alias = new Map<string, string>();
  for (const r of rows.values()) if (r.number === r.group.number) alias.set(r.id, groupKey(r.number));
  // The Expenses row, when given, is the one Expenses top level: the parent of a capped group's own row.
  for (const r of rows.values()) if (r.number === r.group.number && groupOf(r).cap !== undefined && r.parentId !== null && rows.has(r.parentId)) alias.set(r.parentId, EXPENSES_KEY);
  const keyOf = (r: TreeRow) => alias.get(r.id) ?? r.id;

  const nodes = new Map<string, PickerNode<T> & { up: string | null }>();
  const ensure = (key: string, number: string, name: string, up: string | null) => nodes.get(key) ?? nodes.set(key, { key, number, name, item: null, children: [], count: 0, up }).get(key)!;
  const groupUp = (g: PickerGroup) => (g.cap !== undefined ? EXPENSES_KEY : null);
  for (const r of rows.values()) {
    const key = keyOf(r);
    const g = groupOf(r);
    const up = key === EXPENSES_KEY ? null : key === groupKey(r.number) ? groupUp(g) : r.parentId !== null && rows.has(r.parentId) ? keyOf(rows.get(r.parentId)!) : groupKey(g.number);
    const n = ensure(key, r.number, r.name, up);
    Object.assign(n, { number: r.number, name: r.name, up });
    if (offered.has(r.id)) n.item = offered.get(r.id)!;
  }
  // Group nodes and the Expenses top level that no row stands for.
  for (const n of [...nodes.values()]) {
    if (n.up === null || nodes.has(n.up)) continue;
    if (n.up === EXPENSES_KEY) ensure(EXPENSES_KEY, '', EXPENSES_CAP, null);
    else {
      const g = groups.get(n.up.slice(1))!;
      ensure(n.up, g.number, g.name, groupUp(g));
      if (g.cap !== undefined) ensure(EXPENSES_KEY, '', EXPENSES_CAP, null);
    }
  }
  for (const n of nodes.values()) if (n.up !== null) nodes.get(n.up)!.children.push(n);
  const count = (n: PickerNode<T>): number => (n.count = n.children.reduce((s, c) => s + count(c) + (c.item ? 1 : 0), 0));
  const finish = (list: PickerNode<T>[], all = false): PickerNode<T>[] => {
    const kept = all ? list : list.filter((n) => n.item !== null || n.count > 0);
    for (const n of kept) n.children = finish(n.children);
    // Expenses sorts at its lowest group when no Expenses row gives it a number.
    for (const n of kept) if (n.number === '') n.number = n.children[0]?.number ?? '5000';
    return kept.sort(byNumber).map((n) => ({ key: n.key, number: n.number, name: n.name, item: n.item, children: n.children, count: n.count }));
  };
  // The five top levels are always drawn (lead ruling 2026-12-20): one with nothing to choose stays, with a count of 0.
  for (const top of TOP_LEVELS) if (!nodes.has(top.key)) ensure(top.key, top.number, top.name, null);
  const tops = [...nodes.values()].filter((n) => n.up === null);
  for (const t of tops) count(t);
  const kept = finish(tops);
  return kept.concat(finish(tops.filter((t) => TOP_KEYS.has(t.key) && !kept.some((k) => k.key === t.key)).map((t) => Object.assign(t, { count: 0 })), true)).sort(byNumber);
}

/** `empty`: the one muted line an open top level with nothing to choose shows ("No accounts to choose here."); never chosen, never a parent. */
export type TreeLine<T> = { key: string; level: number; node: PickerNode<T>; parent: boolean; open: boolean; choosable: boolean; empty?: true };

/** The rows drawn, in keyboard order: a node's children follow it only when its key is open. */
export function visibleLines<T>(tree: readonly PickerNode<T>[], open: ReadonlySet<string>): TreeLine<T>[] {
  const out: TreeLine<T>[] = [];
  const walk = (list: readonly PickerNode<T>[], level: number) => {
    for (const node of list) {
      // A top level always opens and closes, so all five look alike; opened with nothing under it, it shows the one muted line.
      const parent = node.children.length > 0 || (level === 0 && TOP_KEYS.has(node.key));
      const isOpen = parent && open.has(node.key);
      out.push({ key: node.key, level, node, parent, open: isOpen, choosable: node.item !== null });
      if (isOpen && node.children.length === 0) out.push({ key: `${node.key}:empty`, level: level + 1, node, parent: false, open: false, choosable: false, empty: true });
      if (isOpen) walk(node.children, level + 1);
    }
  };
  walk(tree, 0);
  return out;
}

/** The keys from a top level down to the node that `hit` finds, that node last; null when none does. */
function pathTo<T>(tree: readonly PickerNode<T>[], hit: (n: PickerNode<T>) => boolean): string[] | null {
  for (const n of tree) {
    if (hit(n)) return [n.key];
    const below = pathTo(n.children, hit);
    if (below) return [n.key, ...below];
  }
  return null;
}

/** What the list opens on (K4): with a value, exactly its ancestors; with none and `startGroup` (a group number), that node and its ancestors; else nothing. */
export function startOpenKeys<T extends { id: string }>(tree: readonly PickerNode<T>[], value: string | null, startGroup: string | null): Set<string> {
  const at = value !== null ? pathTo(tree, (n) => n.item?.id === value) : null;
  if (at) return new Set(at.slice(0, -1));
  const g = startGroup !== null ? pathTo(tree, (n) => n.key === groupKey(startGroup) || n.number === startGroup) : null;
  return new Set(g ?? []);
}

/** Right and Left on the tree (K6), with the search field empty. Right opens a closed parent or moves into an open one; Left closes an open parent or moves to its parent. */
export function treeArrow<T>(lines: readonly TreeLine<T>[], open: ReadonlySet<string>, activeKey: string, dir: 'right' | 'left'): { open: Set<string>; active: string } {
  const next = new Set(open);
  const at = lines.findIndex((l) => l.key === activeKey);
  const line = lines[at];
  if (!line) return { open: next, active: activeKey };
  if (dir === 'right') {
    if (!line.parent) return { open: next, active: activeKey };
    if (!line.open) return (next.add(line.key), { open: next, active: activeKey });
    return { open: next, active: lines[at + 1]?.key ?? activeKey };
  }
  if (line.parent && line.open) return (next.delete(line.key), { open: next, active: activeKey });
  for (let i = at - 1; i >= 0; i--) if (lines[i]!.level === line.level - 1) return { open: next, active: lines[i]!.key };
  return { open: next, active: activeKey };
}

/** The search (K5): every match, in number order. */
export const searchItems = <T extends { number: string; name: string }>(items: readonly T[], query: string): T[] => (query.trim() ? items.filter((i) => isMatch(i, query)).sort(byNumber) : []);

/** A match shows its number only when the number matched and the name did not (layout B). */
export const showsNumber = (it: { number: string; name: string }, query: string): boolean => {
  const spans = query.trim() ? matchSpans(it, query) : null;
  return spans !== null && spans.length === 0;
};

/** How much of the number a number match marks: the longest typed word it starts with. */
export const numberMark = (number: string, query: string): number => Math.max(0, ...query.toLowerCase().split(/\s+/).filter((w) => w && number.startsWith(w)).map((w) => w.length));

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

/** The parent rows of a picker built from a chart read: every row, placed; the tree keeps only those with something offered under them. */
export const chartParents = <T extends { id: string; parentId: string | null; number: string; name: string; group?: string | null }>(rows: readonly T[]): TreeRow[] =>
  rows.map((r) => ({ id: r.id, parentId: r.parentId, number: r.number, name: r.name, group: placeIn(rows, r).group }));

/** The same from the picker data a server read gives (`groupNumber`, `groupName`, `depth` with the group at 0) and the account's path from its group, itself included. */
export function placeByPath(a: { groupNumber: string; groupName: string; depth: number; path: string; class?: string }): Required<Pick<Groupable, 'group' | 'depth' | 'trail'>> {
  const names = a.path.split(' › ');
  const group: PickerGroup = a.class === 'expense' ? { number: a.groupNumber, name: a.groupName, cap: EXPENSES_CAP } : { number: a.groupNumber, name: a.groupName };
  return { group, depth: a.depth - 1, trail: names.slice(1, -1).join(' › ') };
}

/** A server read's parent rows (`accountParents`, or `entryAccounts` rows that take no postings) as tree rows; a group's cap comes from the items in it. */
export const readParents = (rows: readonly { id: string; parentId: string | null; number: string; name: string; groupNumber: string; groupName: string }[]): TreeRow[] =>
  rows.map((r) => ({ id: r.id, parentId: r.parentId, number: r.number, name: r.name, group: { number: r.groupNumber, name: r.groupName } }));
