// The chart's long-list logic (DESIGN § Chart templates, "Long lists, on every chart"): which rows hold others and how many,
// what starts closed, and which rows show for a Find (its matcher is view.ts's, shared with the pickers). Pure; the page keeps the open and closed state.
import { isMatch } from './view';

/** `isGroup`: one of the four groups, open at the start like a root (the three expense groups sit under Expenses, not at the top). */
export type TreeRow = { id: string; parentId: string | null; number: string; name: string; isGroup?: boolean };

/** Every account under each row (all depths), by id; a row with none is absent. */
export function countsUnder(rows: readonly TreeRow[]): Map<string, number> {
  const parent = new Map(rows.map((r) => [r.id, r.parentId]));
  const out = new Map<string, number>();
  for (const r of rows) for (let p = r.parentId; p !== null && p !== undefined; p = parent.get(p) ?? null) out.set(p, (out.get(p) ?? 0) + 1);
  return out;
}

/** The start: the top levels and the groups open; every other account with accounts under it closed. */
export const startClosed = (rows: readonly TreeRow[]): Set<string> => {
  const counts = countsUnder(rows);
  return new Set(rows.filter((r) => r.parentId !== null && !r.isGroup && counts.has(r.id)).map((r) => r.id));
};

/** Collapse all: every row with accounts under it, the roots included. */
export const allClosed = (rows: readonly TreeRow[]): Set<string> => new Set(countsUnder(rows).keys());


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
