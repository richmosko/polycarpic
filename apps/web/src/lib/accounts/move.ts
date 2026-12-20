// Move account (POLY-212 ruling §6; DESIGN spec § Moving an account): the two calls and the dialog's pure logic. Names are text only.
import { MOVE_MAX_ACCOUNTS, type ChartTree, type GroupKey, type MovePreview, type MoveRow, type MoveTargets } from '@poly/ledger/chart';
import type { CategoryAccount, CategoryList } from './types';
import { groupStart, placeIn, type PickerGroup } from './picker';
import { tagName } from './copy';
import { MOVE_COPY as M, reasonText, SELF_REASON, type PlaceFacts, type ReasonContext } from './copy-move';

export type { MovePreview, MoveRow };

/** A refusal the dialog draws: the route's code, or what the page knows of an answer that carried none. */
export type MoveCode = string;
export type PreviewAnswer = { ok: true; preview: MovePreview } | { ok: false; code: MoveCode };
export type MoveAnswer = { ok: true; rows: MoveRow[] } | { ok: false; code: MoveCode };

/** The status and body of an answer as a code: 429 is the rate limit, whatever its body says; 401 sends to sign-in; no answer is `no_answer`. */
async function codeOf(r: Response): Promise<MoveCode> {
  if (r.status === 401) return 'sign_in';
  if (r.status === 429) return 'rate_limited';
  if (r.status === 404) return 'not_found';
  const body: unknown = await r.json().catch(() => null);
  const code = body && typeof body === 'object' ? (body as Record<string, unknown>).code : undefined;
  return typeof code === 'string' ? code : 'failed';
}

const one = (entityId: string, accountId: string) => `/api/v1/entities/${encodeURIComponent(entityId)}/accounts/${encodeURIComponent(accountId)}`;

export async function previewMove(entityId: string, accountId: string, parentId: string, fetcher: typeof fetch = fetch): Promise<PreviewAnswer> {
  try {
    const r = await fetcher(`${one(entityId, accountId)}/move-preview?${new URLSearchParams({ parentId })}`);
    if (r.status === 200) return { ok: true, preview: (await r.json()) as MovePreview };
    return { ok: false, code: await codeOf(r) };
  } catch {
    return { ok: false, code: 'no_answer' };
  }
}

export async function saveMove(entityId: string, accountId: string, parentId: string, expect: readonly string[], fetcher: typeof fetch = fetch): Promise<MoveAnswer> {
  try {
    const r = await fetcher(`${one(entityId, accountId)}/move`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ parentId, expect }) });
    if (r.status === 200) return { ok: true, rows: ((await r.json()) as { rows: MoveRow[] }).rows };
    return { ok: false, code: await codeOf(r) };
  } catch {
    return { ok: false, code: 'no_answer' };
  }
}

/** Every account under one, at any depth, in the list's order. */
export function subtreeOf(accounts: readonly CategoryAccount[], id: string): CategoryAccount[] {
  const kids = new Map<string, CategoryAccount[]>();
  for (const a of accounts) if (a.parentId) (kids.get(a.parentId) ?? kids.set(a.parentId, []).get(a.parentId)!).push(a);
  const out: CategoryAccount[] = [];
  const walk = (p: string, d: number) => {
    for (const c of kids.get(p) ?? []) {
      out.push({ ...c, depth: d });
      walk(c.id, d + 1);
    }
  };
  walk(id, 1);
  return out;
}

/** "Moves with it": how many accounts sit under it and in how many levels. */
export function movesWith(accounts: readonly CategoryAccount[], id: string): { count: number; levels: number; text: string } {
  const under = subtreeOf(accounts, id);
  const levels = under.reduce((m, a) => Math.max(m, a.depth), 0);
  const text = under.length === 0 ? M.movesNothing : levels <= 1 ? M.movesFlat(under.length) : M.movesDeep(under.length, levels);
  return { count: under.length, levels, text };
}

/** The class root or category group an account sits in (the class root for a balance-sheet account; the group for a category, never Expenses above it). */
export function homeOf(accounts: readonly CategoryAccount[], a: CategoryAccount): CategoryAccount {
  const byId = new Map(accounts.map((x) => [x.id, x]));
  const chain: CategoryAccount[] = [a];
  for (let p = a.parentId ? byId.get(a.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) chain.unshift(p);
  return chain[groupStart(chain)]!;
}

/** Why Move is listed disabled in a row's menu (spec "Where it starts"), or null when it can be used. */
export type MenuBlock = { kind: 'too_many'; text: string } | { kind: 'nowhere'; text: string } | null;
export function menuBlock(accounts: readonly CategoryAccount[], a: CategoryAccount, targets: MoveTargets | null): MenuBlock {
  const under = subtreeOf(accounts, a.id).length;
  if (under + 1 > MOVE_MAX_ACCOUNTS) return { kind: 'too_many', text: M.menuTooMany(under) };
  if (!targets || targets.offered.length > 0) return null;
  const home = homeOf(accounts, a);
  const byId = new Map(accounts.map((x) => [x.id, x]));
  const inHome = (id: string) => {
    const r = byId.get(id);
    return r !== undefined && homeOf(accounts, r).id === home.id;
  };
  const kept = targets.left.filter((l) => l.reason === 'kept' && inHome(l.id)).map((l) => byId.get(l.id)!.name);
  return { kind: 'nowhere', text: M.nowhere(home.name, kept) };
}

/** A picker line: an offered place, or a left-out one with its reason (`why`), which only a search shows. */
export type MovePlace = { id: string; number: string; name: string; own?: string; tag: string | null; contra: { side: 'debit' | 'credit'; cls: CategoryAccount['class'] } | null; why?: string; group: PickerGroup; depth: number; trail: string; parentId: string | null };

/** The picker's places, from `moveTargets` and the chart: what it offers (grouped), and what a search shows dimmed with its reason. */
export function placesFor(accounts: readonly CategoryAccount[], a: CategoryAccount, targets: MoveTargets, systemKeys: ReadonlyMap<string, string | null>): { offered: MovePlace[]; left: MovePlace[] } {
  const byId = new Map(accounts.map((x) => [x.id, x]));
  const home = homeOf(accounts, a);
  const ctx: ReasonContext = { name: a.name, cls: a.class, treatment: tagName(a.taxTag) ?? '', groupNumber: home.number };
  const place = (r: CategoryAccount): MovePlace => {
    const at = placeIn(accounts, r);
    const root = r.parentId === null || r.isGroup === true;
    return {
      id: r.id,
      number: r.number,
      name: r.name,
      tag: r.taxTag,
      contra: r.contra ? { side: r.normalSide, cls: r.class } : null,
      parentId: r.parentId,
      ...at,
      ...(root ? { own: r.group !== '' ? M.groupItself : M.classItself } : {}),
    };
  };
  const facts = (r: CategoryAccount): PlaceFacts => {
    const clash = accounts.find((c) => c.parentId === r.id && c.id !== a.id && c.name.toLowerCase() === a.name.toLowerCase());
    return { name: r.name, cls: r.class, custodialType: r.custodial?.accountType ?? null, systemKey: r.storedKey ?? systemKeys.get(r.id) ?? null, clash: clash ? { name: clash.name, number: clash.number } : null };
  };
  const offered = targets.offered.flatMap((id) => (byId.has(id) ? [place(byId.get(id)!)] : []));
  const self = { ...place(a), why: SELF_REASON };
  const left = [self, ...targets.left.flatMap((l) => (byId.has(l.id) ? [{ ...place(byId.get(l.id)!), why: reasonText(l.reason, facts(byId.get(l.id)!), ctx) }] : []))];
  return { offered, left };
}

/** POLY-206's period fields, for a list built without them; moveTargets does not read them (merge of POLY-206). */
const NO_PERIOD: Pick<ChartTree, 'asOf' | 'period' | 'equity'> = { asOf: '', period: { from: '', to: '' }, equity: { retainedEarnings: '0.00', netIncome: '0.00' } };

/** The screens' list as the wire tree `moveTargets` reads: a row outside the category groups carries no group. */
export const treeOf = (list: CategoryList): ChartTree => ({ accounts: list.accounts.map(({ storedKey, ...a }) => ({ ...a, group: a.group === '' ? null : (a.group as GroupKey), systemKey: storedKey !== undefined ? storedKey : (a.systemKey ?? null) })), tags: list.tags, canEdit: true, pageCustodialTypes: list.pageCustodialTypes, ...(list.gl ?? NO_PERIOD) });

/** The preview's rows in chart order: by new number, whose text order is tree order. */
export const chartOrder = (rows: readonly MoveRow[]): MoveRow[] => [...rows].sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));

/** The rows whose new number differs from the last preview's: the `preview_stale` redraw marks them Changed. */
export function changedRows(before: readonly MoveRow[], after: readonly MoveRow[]): Set<string> {
  const was = new Map(before.map((r) => [r.id, r.to]));
  return new Set(after.filter((r) => was.get(r.id) !== r.to).map((r) => r.id));
}

/** The width of the chart's Number column: its longest number, up to 20 characters, when any number is deeper than one suffix (`cat-table--deep`). */
export function numberWidth(accounts: readonly { number: string }[]): number | null {
  const deep = accounts.some((a) => a.number.split('-').length > 2);
  if (!deep) return null;
  return Math.min(20, accounts.reduce((m, a) => Math.max(m, a.number.length), 0));
}
