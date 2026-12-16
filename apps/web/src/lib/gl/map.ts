// The balance sheet map's layout (DESIGN § Treemap prototype). Pure: it takes the chart's rows and the two computed lines and returns tiles in
// percent of the map. Each half holds the balances on its side of the books (debits left, credits right), so the halves are equal by construction;
// a deduction or a balance below zero sits on the other half, hatched, in a strip along its foot. Nesting and labels go by parent id, never by number.
import { formatMoney } from '../format/money';
import { cents } from '../transactions/money';

type Cls = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export interface MapRow {
  id: string;
  parentId: string | null;
  name: string;
  class: Cls;
  normalSide: 'debit' | 'credit';
  contra: boolean;
  /** The account's own lines, on its own normal side (ChartRow.balance). */
  balance: string;
  /** Own plus everything under it, on its own normal side (ChartRow.total). */
  total: string;
}
export type Element = 'assets' | 'liabilities' | 'equity';
export interface Tile {
  key: string;
  /** The register it links to; null for a computed line (no register, G13). */
  accountId: string | null;
  label: string;
  amount: string;
  /** "<path>: <amount>", and ", computed: no register" on a computed line. */
  name: string;
  element: Element;
  deduct: boolean;
  computed: boolean;
  /** The plain words a deduction or a negative balance carries in the list under the map. */
  words: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Whether its name shows (64×22 px and up); an unlabelled tile is in the list under the map. */
  labelled: boolean;
  size: bigint;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface MapLayout {
  tiles: Tile[];
  groups: Rect[];
  totals: { assets: string; liabilities: string; equity: string };
  /** Every tile whose name does not show, largest first. */
  small: Tile[];
  empty: boolean;
}

const ELEMENT: Record<'asset' | 'liability' | 'equity', Element> = { asset: 'assets', liability: 'liabilities', equity: 'equity' };
const HOME: Record<Element, 'dr' | 'cr'> = { assets: 'dr', liabilities: 'cr', equity: 'cr' };
const plain = (n: bigint) => `${n < 0n ? '-' : ''}${(n < 0n ? -n : n) / 100n}.${String((n < 0n ? -n : n) % 100n).padStart(2, '0')}`;
const abs = (n: bigint) => (n < 0n ? -n : n);
const money = (n: bigint) => formatMoney(plain(n));

/** The plain words of a deduction or a negative balance (DESIGN: made only from class, contra flag and amount). */
export function wordsFor(el: Element, contra: boolean): string {
  if (contra) return el === 'assets' ? 'taken off what is owned' : el === 'liabilities' ? 'taken off what is owed' : 'taken off what is left over';
  return el === 'assets' ? 'below zero, so it counts as owed' : el === 'liabilities' ? 'below zero, so it counts as owned' : 'below zero, so it is taken off what is left over';
}

// ---- squarified treemap (Bruls, Huizing, van Wijk) -------------------------------------------------------------------------------------------
export function squarify<T>(items: readonly { value: number; item: T }[], r: Rect): (Rect & { item: T })[] {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const sum = list.reduce((s, i) => s + i.value, 0);
  if (sum <= 0 || r.w <= 0 || r.h <= 0) return [];
  const scale = (r.w * r.h) / sum;
  const out: (Rect & { item: T })[] = [];
  let rect = { ...r };
  let row: { area: number; item: T }[] = [];
  const worst = (rw: { area: number }[], side: number) => {
    const s = rw.reduce((t, i) => t + i.area, 0);
    const max = Math.max(...rw.map((i) => i.area));
    const min = Math.min(...rw.map((i) => i.area));
    return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
  };
  const place = () => {
    const s = row.reduce((t, i) => t + i.area, 0);
    if (rect.w >= rect.h) {
      const w = s / rect.h;
      let y = rect.y;
      for (const i of row) {
        const h = i.area / w;
        out.push({ x: rect.x, y, w, h, item: i.item });
        y += h;
      }
      rect = { x: rect.x + w, y: rect.y, w: rect.w - w, h: rect.h };
    } else {
      const h = s / rect.w;
      let x = rect.x;
      for (const i of row) {
        const w = i.area / h;
        out.push({ x, y: rect.y, w, h, item: i.item });
        x += w;
      }
      rect = { x: rect.x, y: rect.y + h, w: rect.w, h: rect.h - h };
    }
    row = [];
  };
  for (const i of list) {
    const next = { area: i.value * scale, item: i.item };
    const side = Math.min(rect.w, rect.h);
    if (row.length === 0 || worst([...row, next], side) <= worst(row, side)) row.push(next);
    else {
      place();
      row.push(next);
    }
  }
  if (row.length) place();
  return out;
}

// ---- the map ------------------------------------------------------------------------------------------------------------------------------
interface Node {
  key: string;
  row: MapRow | null;
  /** This node's own tile value on this half (cents, > 0), 0 when it draws none. */
  own: bigint;
  children: Node[];
  value: bigint;
  computed: { name: string; label: string } | null;
}
interface Leaf {
  key: string;
  accountId: string | null;
  label: string;
  path: string;
  element: Element;
  size: bigint;
  amount: string;
  contra: boolean;
  computed: boolean;
}

/**
 * Lays the balance sheet out in a W×H px box. Each account's own balance is one block; a parent with a single block under it draws that block
 * labelled with its own name (a class with one custodian). `equity` is credit-positive.
 */
export function layoutMap(rows: readonly MapRow[], equity: { retainedEarnings: string; netIncome: string }, W: number, H: number): MapLayout {
  const sheet = rows.filter((r) => r.class === 'asset' || r.class === 'liability' || r.class === 'equity');
  const byId = new Map(sheet.map((r) => [r.id, r]));
  const kids = new Map<string | null, MapRow[]>();
  for (const r of sheet) kids.set(r.parentId, [...(kids.get(r.parentId) ?? []), r]);
  const pathOf = (r: MapRow): string => {
    const names = [r.name];
    for (let p = r.parentId ? byId.get(r.parentId) : undefined, i = 0; p && i < 64; p = p.parentId ? byId.get(p.parentId) : undefined, i++) names.unshift(p.name);
    return names.join(' › ');
  };
  const elementOf = (r: MapRow): Element => {
    let at = r;
    for (let i = 0; at.parentId && byId.has(at.parentId) && i < 64; i++) at = byId.get(at.parentId)!;
    return ELEMENT[at.class as 'asset' | 'liability' | 'equity'];
  };
  /** Debit-positive own balance. */
  const dr = (r: MapRow) => (r.normalSide === 'debit' ? cents(r.balance) : -cents(r.balance));
  const sideOf = (d: bigint): 'dr' | 'cr' => (d > 0n ? 'dr' : 'cr');

  const re = cents(equity.retainedEarnings);
  const ni = cents(equity.netIncome);
  const computedLines = [
    { key: 'retained', name: 'Retained earnings', v: re },
    { key: 'net', name: 'Net income', v: ni },
  ].filter((c) => c.v !== 0n);

  // Deductions: a balance on the half opposite its element's home, and a negative computed line.
  const deductions: Record<'dr' | 'cr', Leaf[]> = { dr: [], cr: [] };
  for (const r of sheet) {
    const d = dr(r);
    if (d === 0n) continue;
    const el = elementOf(r);
    const side = sideOf(d);
    if (side === HOME[el]) continue;
    const own = cents(r.balance);
    const label = r.contra ? `Less: ${r.name}` : r.name;
    const amount = r.contra ? (own > 0n ? `(${money(abs(d))})` : money(abs(d))) : money(own);
    const path = r.contra ? [...pathOf(r).split(' › ').slice(0, -1), label].join(' › ') : pathOf(r);
    deductions[side].push({ key: r.id, accountId: r.id, label, path, element: el, size: abs(d), amount, contra: r.contra, computed: false });
  }
  const equityRoot = sheet.find((r) => r.parentId === null && r.class === 'equity');
  for (const c of computedLines)
    if (c.v < 0n) deductions.dr.push({ key: c.key, accountId: null, label: c.name, path: `${equityRoot?.name ?? 'Equity'} › ${c.name}`, element: 'equity', size: -c.v, amount: money(c.v), contra: false, computed: true });

  // Normal blocks: a tree per half of the accounts drawing on their element's home half, with the positive computed lines under Equity.
  const build = (r: MapRow, side: 'dr' | 'cr'): Node => {
    const d = dr(r);
    const own = d !== 0n && sideOf(d) === side && HOME[elementOf(r)] === side ? abs(d) : 0n;
    const children = (kids.get(r.id) ?? []).map((c) => build(c, side)).filter((n) => n.value > 0n);
    if (r.parentId === null && r.class === 'equity' && side === 'cr')
      for (const c of computedLines) if (c.v > 0n) children.push({ key: c.key, row: null, own: c.v, children: [], value: c.v, computed: { name: c.name, label: c.name } });
    return { key: r.id, row: r, own, children, value: own + children.reduce((s, n) => s + n.value, 0n), computed: null };
  };
  const roots = (kids.get(null) ?? []).filter((r) => r.class === 'asset' || r.class === 'liability' || r.class === 'equity');
  const halves: Record<'dr' | 'cr', Node[]> = { dr: [], cr: [] };
  for (const side of ['dr', 'cr'] as const) halves[side] = roots.map((r) => build(r, side)).filter((n) => n.value > 0n);

  const tiles: Tile[] = [];
  const groups: Rect[] = [];
  const pct = (r: Rect): Rect => ({ x: (r.x / W) * 100, y: (r.y / H) * 100, w: (r.w / W) * 100, h: (r.h / H) * 100 });
  const push = (l: Leaf, r: Rect, deduct: boolean) =>
    tiles.push({
      key: l.key,
      accountId: l.accountId,
      label: l.label,
      amount: l.amount,
      name: `${l.path}: ${l.amount}${l.computed ? ', computed: no register' : ''}`,
      element: l.element,
      deduct,
      computed: l.computed,
      words: deduct ? wordsFor(l.element, l.contra) : null,
      ...pct(r),
      labelled: r.w >= 64 && r.h >= 22,
      size: l.size,
    });

  /** A node's single drawn block, when it has exactly one (no own value and one child down the chain). */
  const single = (n: Node): Node | null => (n.own === 0n && n.children.length === 1 ? (single(n.children[0]!) ?? n.children[0]!) : n.children.length === 0 ? n : null);
  const leafOf = (n: Node, label: string): Leaf =>
    n.computed
      ? { key: n.key, accountId: null, label, path: `${equityRoot?.name ?? 'Equity'} › ${n.computed.name}`, element: 'equity', size: n.value, amount: money(n.value), contra: false, computed: true }
      : { key: n.key, accountId: n.row!.id, label, path: pathOf(n.row!), element: elementOf(n.row!), size: n.value, amount: money(n.own), contra: false, computed: false };

  const draw = (items: Node[], r: Rect, top: boolean) => {
    for (const p of squarify(items.map((n) => ({ value: Number(n.value), item: n })), r)) {
      const n = p.item;
      const one = single(n);
      if (one) {
        // A class with one block draws it under the class's name (its accessible name keeps the full path).
        const label = n === one ? (one.computed ? one.computed.label : one.row!.name) : n.row!.name;
        push(leafOf(one, label), p, false);
        continue;
      }
      const parts: Node[] = [...n.children];
      if (n.own > 0n) parts.push({ key: `${n.key}:own`, row: n.row, own: n.own, children: [], value: n.own, computed: null });
      if (!top) groups.push(pct(p));
      draw(parts, p, false);
    }
  };

  const gap = W * 0.006;
  const half = (W - gap) / 2;
  for (const side of ['dr', 'cr'] as const) {
    const x0 = side === 'dr' ? 0 : half + gap;
    const normal = halves[side].reduce((s, n) => s + n.value, 0n);
    const off = deductions[side].reduce((s, l) => s + l.size, 0n);
    const all = normal + off;
    if (all === 0n) continue;
    const stripH = (Number(off) / Number(all)) * H;
    // Each element's root is its own block at the top of a half, so Liabilities and Equity are separate groups on the right.
    const tops = halves[side];
    if (tops.length > 1) {
      for (const p of squarify(tops.map((n) => ({ value: Number(n.value), item: n })), { x: x0, y: 0, w: half, h: H - stripH })) {
        const one = single(p.item);
        if (one) push(leafOf(one, one.computed ? one.computed.label : one.row!.name), p, false);
        else {
          groups.push(pct(p));
          const parts = [...p.item.children];
          if (p.item.own > 0n) parts.push({ key: `${p.item.key}:own`, row: p.item.row, own: p.item.own, children: [], value: p.item.own, computed: null });
          draw(parts, p, false);
        }
      }
    } else if (tops.length === 1) {
      const t = tops[0]!;
      const parts = [...t.children];
      if (t.own > 0n) parts.push({ key: `${t.key}:own`, row: t.row, own: t.own, children: [], value: t.own, computed: null });
      draw(parts, { x: x0, y: 0, w: half, h: H - stripH }, true);
    }
    let x = x0;
    for (const l of [...deductions[side]].sort((a, b) => (b.size > a.size ? 1 : b.size < a.size ? -1 : 0))) {
      const w = (Number(l.size) / Number(off)) * half;
      push(l, { x, y: H - stripH, w, h: stripH }, true);
      x += w;
    }
  }

  const rootFig = (cls: 'asset' | 'liability' | 'equity') => {
    const r = roots.find((x) => x.class === cls);
    return r ? cents(r.total) : 0n;
  };
  const totals = { assets: money(rootFig('asset')), liabilities: money(rootFig('liability')), equity: money(rootFig('equity') + re + ni) };
  const small = tiles.filter((t) => !t.labelled).sort((a, b) => (b.size > a.size ? 1 : b.size < a.size ? -1 : 0));
  return { tiles, groups, totals, small, empty: tiles.length === 0 };
}
