// Pure logic of the category screens: list order, indent, the add dialog's checks, the picker's search and the tags a parent allows.
import { GROUP_KEYS } from '@poly/ledger/chart';
import { groupStart } from './picker';
import type { CategoryAccount, CategoryList, ChartTreeDTO, CustodialType, GroupKey, TaxTag } from './types';

const isGroupKey = (k: string | null): k is GroupKey => k !== null && (GROUP_KEYS as readonly string[]).includes(k);

/**
 * The wire chart as the screens read it. The four groups (Income, and the three expense groups under Expenses), known by their stored key and
 * never by number, are shaded rows; a read-only income or expense row with a tax treatment is 4100 or 4200 (kept up by lot sales), and one
 * with none is 7990 (the legacy bucket).
 */
export function listOf(dto: ChartTreeDTO): CategoryList {
  const accounts = dto.accounts.map((a): CategoryAccount => {
    if (isGroupKey(a.systemKey)) return { ...a, group: a.systemKey, isGroup: true, storedKey: a.systemKey };
    // A system row is one the server calls its own (`chart.ts` `own`): a stored key or a custodial role, read from fields every reader
    // gets; never `canRename`, which is false for every row a viewer reads (POLY-258, ruling K10).
    const system = a.group !== null && (a.systemKey !== null || a.custodial !== null);
    const systemKey = system ? (a.taxTag === null ? 'legacy_expenses' : 'gain') : null;
    return { ...a, group: a.group ?? '', systemKey, storedKey: a.systemKey };
  });
  return { accounts, tags: dto.tags, pageCustodialTypes: dto.pageCustodialTypes, gl: { asOf: dto.asOf, period: dto.period, equity: dto.equity } };
}

/** The lock a chart row shows (POLY-258, K10): read from `systemKey` alone, which `listOf` sets from fields every reader gets. */
export const lockOf = (a: { systemKey?: string | null }): 'legacy' | 'gains' | null => (a.systemKey === 'legacy_expenses' ? 'legacy' : a.systemKey === 'gain' ? 'gains' : null);

/**
 * A chart row drawn muted (POLY-258, lead ruling): an inactive row, or a balance-sheet row the books keep (a stored system key or a custodial
 * account). Read from fields every reader gets, never `canRename`, so a viewer sees the rows an owner sees muted.
 */
export const isMutedRow = (a: CategoryAccount): boolean => a.inactive || (a.group === '' && a.parentId !== null && ((a.storedKey ?? null) !== null || a.custodial !== null));

/** Text order of the number is tree order (ruling Addendum 2): `-` sorts below every digit, so a plain code-unit compare is right. */
/** True when the entity has no category of its own yet: only the groups and the books' own system rows (4100/4200 gains) sit under them. */
export const isBare = (list: CategoryList): boolean => !list.accounts.some((a) => a.group !== '' && !a.isGroup && !a.systemKey);

export const byNumber = (a: { number: string }, b: { number: string }): number => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0);

export type Row = CategoryAccount & { depth: number };

/** Rows in number order, each with its depth below its root (an account directly under a root is 0). */
export function rowsOf(list: CategoryList): Row[] {
  const byId = new Map(list.accounts.map((a) => [a.id, a]));
  const depthOf = (a: CategoryAccount): number => {
    let d = 0;
    for (let p = a.parentId ? byId.get(a.parentId) : undefined; p && p.parentId !== null; p = byId.get(p.parentId)) d++;
    return d;
  };
  return [...list.accounts].sort(byNumber).map((a) => ({ ...a, depth: depthOf(a) }));
}

/** The chart's even indent step for a name (DESIGN § Five top levels, `.cat-steps`): 42px a level on a desktop, 12px on a phone. */
export const INDENT_STEP = { wide: 42, phone: 12 } as const;

/**
 * How far a name is indented (POLY-239, ruling K1): none for a root, then one even step a level from the first level, so the three expense
 * groups sit one step under Expenses. `depth` as `rowsOf` and TemplatePreview give it (a row directly under a root is 0). Never the number.
 */
export const nameIndent = (r: { parentId: string | null; depth: number }, step: number): number => (r.parentId === null ? 0 : (Math.max(0, r.depth) + 1) * step);

/** One of the three expense groups: a group that sits under a top level (Expenses), drawn in the lighter band (`.cat-subgroup`). */
export const isSubgroup = (a: { parentId: string | null; isGroup?: boolean }): boolean => a.isGroup === true && a.parentId !== null;

/** Whether a group has any category under it. */
export const groupHasChildren = (list: CategoryList, group: string): boolean => list.accounts.some((a) => !a.isGroup && a.group === group);

/** The treatments offered under a parent: those whose chart group is the parent's group (Addendum 3). */
export const tagsFor = (tags: readonly TaxTag[], group: string): TaxTag[] => tags.filter((t) => t.chartGroup === group);

/** The tax treatment a new category starts on: its parent's, or the only one its group offers. */
export function startingTag(parent: CategoryAccount, tags: readonly TaxTag[]): string | null {
  const offered = tagsFor(tags, parent.group);
  if (offered.length === 1) return offered[0]!.code;
  return parent.taxTag && offered.some((t) => t.code === parent.taxTag) ? parent.taxTag : null;
}

const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u; // control, format (every bidi mark), line and paragraph separators
export type NameFault = 'empty' | 'long' | 'chars' | null;

/** Client-side check of a name (1 to 120, no control or hidden direction characters); the server's answer is the final word. */
export function nameFault(raw: string): NameFault {
  const s = raw.trim();
  if (s.length === 0) return 'empty';
  if (HIDDEN.test(raw)) return 'chars';
  if ([...s.normalize('NFC')].length > 120) return 'long';
  return null;
}

/** Where a name breaks into words for search: spaces and hyphens (DESIGN § Chart templates @ f0bd8d48). */
const BREAK = /[\s\-\u2010\u2011\u2013\u2014]/u;

/**
 * The one account search (Find on a chart, Preview and every picker): each word of the query starts a word of the name, ignoring case,
 * or starts the number. Returns the spans of the name it marks (empty when only the number matched), or null when it doesn't match.
 */
export function matchSpans(it: { number: string; name: string }, query: string): [number, number][] | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const name = it.name.toLowerCase();
  const spans: [number, number][] = [];
  for (const w of words) {
    let at = -1;
    for (let i = name.indexOf(w); i !== -1; i = name.indexOf(w, i + 1)) if (i === 0 || BREAK.test(name[i - 1]!)) {
      at = i;
      break;
    }
    if (at !== -1) spans.push([at, at + w.length]);
    else if (!it.number.startsWith(w)) return null;
  }
  return spans;
}
export const isMatch = (it: { number: string; name: string }, query: string): boolean => matchSpans(it, query) !== null;

/** A name cut into plain and marked parts for the matched text; one plain part when nothing is marked. */
export function marked(name: string, spans: readonly [number, number][] | null): { text: string; hit: boolean }[] {
  const sorted = [...(spans ?? [])].sort((a, b) => a[0] - b[0]);
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [s, e] of sorted) {
    if (e <= at) continue;
    if (s > at) out.push({ text: name.slice(at, s), hit: false });
    out.push({ text: name.slice(Math.max(s, at), e), hit: true });
    at = e;
  }
  if (at < name.length || out.length === 0) out.push({ text: name.slice(at), hit: false });
  return out;
}

/** The picker's search: the one matcher above, in number order. An empty query keeps all. */
export function searchAccounts<T extends { number: string; name: string }>(items: readonly T[], query: string): T[] {
  return query.trim() ? [...items].filter((it) => isMatch(it, query)).sort(byNumber) : [...items].sort(byNumber);
}

/** The matches with one account (by id) moved to the front, the rest in their order; unchanged when it is absent. */
export function leadFirst<T extends { id: string }>(found: readonly T[], leadId: string | null): T[] {
  const at = leadId === null ? -1 : found.findIndex((i) => i.id === leadId);
  return at > 0 ? [found[at]!, ...found.slice(0, at), ...found.slice(at + 1)] : [...found];
}

/**
 * The names of the accounts above one, joined by " › " ("Assets › Cash and cash equivalents"), from its root, or from its group for a category
 * ("Non-deductible expenses › Bills & Utilities", never "Expenses › …"); empty for a root or a group.
 */
export function pathOf(list: CategoryList, a: CategoryAccount): string {
  const byId = new Map(list.accounts.map((x) => [x.id, x]));
  const chain: CategoryAccount[] = [a];
  for (let p = a.parentId ? byId.get(a.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) chain.unshift(p);
  return chain.slice(groupStart(chain), -1).map((p) => p.name).join(' › ');
}

/** Every account that can hold another, as the server says (§8 `add.ledger`): never a custodial sub-account, an inactive account or one the books post to by its role. */
export const underCandidates = (list: CategoryList): CategoryAccount[] => list.accounts.filter((a) => a.add?.ledger);

export type CountsKind = { kind: 'allocation'; nature: string } | { kind: 'outside' } | { kind: 'liability' } | { kind: 'equity' } | null;

/** The line under Under (spec "Where it counts"): by the class and place of the account chosen. Income and expense accounts carry none. */
export function countsFor(parent: CategoryAccount | null): CountsKind {
  if (!parent) return null;
  if (parent.class === 'asset') return parent.natureClass ? { kind: 'allocation', nature: parent.natureClass } : { kind: 'outside' };
  if (parent.class === 'liability') return { kind: 'liability' };
  if (parent.class === 'equity') return { kind: 'equity' };
  return null;
}

export type MenuKey = 'removeChildren' | 'removeUsed' | 'removeUsedInactive' | 'inactiveChildren' | 'inactiveBalance' | 'activeParent';

/** Which reason an unavailable action gets: the server says what each row can take, and the page picks the words from the rows under it (spec "The actions menu"). */
export function menuReasons(list: CategoryList, a: CategoryAccount): { remove: MenuKey | null; inactive: MenuKey | null; active: MenuKey | null } {
  const children = list.accounts.filter((c) => c.parentId === a.id);
  const remove = a.canRemove ? null : children.length > 0 ? 'removeChildren' : a.inactive ? 'removeUsedInactive' : 'removeUsed';
  const inactive = a.inactive || a.canDeactivate ? null : children.some((c) => !c.inactive) ? 'inactiveChildren' : 'inactiveBalance';
  // POLY-190 C9: an inactive account under an inactive one is not made active until that one is.
  const active = a.inactive && !a.canReactivate && list.accounts.some((p) => p.id === a.parentId && p.inactive) ? 'activeParent' : null;
  return { remove, inactive, active };
}

/** The held-at question is asked when the row (or the page) offers a custodial type; from any other row the answer is No. */
export const heldTypes = (list: CategoryList, row: CategoryAccount | null): CustodialType[] => (row ? (row.add?.custodialTypes ?? []) : list.pageCustodialTypes);
