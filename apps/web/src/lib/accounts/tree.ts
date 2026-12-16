// The chart's long-list logic (DESIGN § Chart templates, "Long lists, on every chart"): which rows hold others and how many,
// what starts closed, what Find matches and marks, and which rows show. Pure; the page keeps the open and closed state.

export type TreeRow = { id: string; parentId: string | null; number: string; name: string };

/** Every account under each row (all depths), by id; a row with none is absent. */
export function countsUnder(rows: readonly TreeRow[]): Map<string, number> {
  const parent = new Map(rows.map((r) => [r.id, r.parentId]));
  const out = new Map<string, number>();
  for (const r of rows) for (let p = r.parentId; p !== null && p !== undefined; p = parent.get(p) ?? null) out.set(p, (out.get(p) ?? 0) + 1);
  return out;
}

/** The start: classes and groups (the roots) open; every other account with accounts under it closed. */
export const startClosed = (rows: readonly TreeRow[]): Set<string> => {
  const counts = countsUnder(rows);
  return new Set(rows.filter((r) => r.parentId !== null && counts.has(r.id)).map((r) => r.id));
};

/** Collapse all: every row with accounts under it, the roots included. */
export const allClosed = (rows: readonly TreeRow[]): Set<string> => new Set(countsUnder(rows).keys());

/**
 * Where Find (and the grouped picker) matches a name: the text at the start of a word, ignoring case, words split at spaces and
 * hyphens (spec @ f0bd8d48). Returns the matched span, or null. A word start keeps "boat" from matching inside "Sailboat".
 */
export function nameHit(name: string, query: string): [number, number] | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const n = name.toLowerCase();
  for (let at = n.indexOf(q); at !== -1; at = n.indexOf(q, at + 1)) {
    if (at === 0 || /[\s\-‐‑–—]/u.test(n[at - 1]!)) return [at, at + q.length];
  }
  return null;
}

/** A Find match: the name matches at a word start, or the number starts with the text. */
export const isMatch = (r: { number: string; name: string }, query: string): boolean => {
  const q = query.trim();
  return q !== '' && (nameHit(r.name, q) !== null || r.number.startsWith(q));
};

export type Shown<T> = { row: T; context: boolean };

/**
 * The rows that show, in the given order. With no query: a row shows when no row above it is closed. With a query: the matches
 * and every row above a match (as context, dimmed); `closed` then holds what the person closed during this search.
 */
export function visibleRows<T extends TreeRow>(rows: readonly T[], closed: ReadonlySet<string>, query: string): { shown: Shown<T>[]; matches: number } {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const above = (r: T): T[] => {
    const out: T[] = [];
    for (let p = r.parentId ? byId.get(r.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) out.push(p);
    return out;
  };
  const hidden = (r: T) => above(r).some((p) => closed.has(p.id));
  if (!query.trim()) return { shown: rows.filter((r) => !hidden(r)).map((row) => ({ row, context: false })), matches: 0 };
  const hits = new Set(rows.filter((r) => isMatch(r, query)).map((r) => r.id));
  const context = new Set<string>();
  for (const r of rows) if (hits.has(r.id)) for (const p of above(r)) if (!hits.has(p.id)) context.add(p.id);
  const shown = rows.filter((r) => (hits.has(r.id) || context.has(r.id)) && !hidden(r)).map((row) => ({ row, context: context.has(row.id) }));
  return { shown, matches: hits.size };
}

/** Open and closed are kept while the page is open, per entity (a module-level store, gone on reload). */
const kept = new Map<string, Set<string>>();
export const keptClosed = (entity: string): Set<string> | undefined => kept.get(entity);
export const keepClosed = (entity: string, closed: Set<string>): void => void kept.set(entity, closed);
