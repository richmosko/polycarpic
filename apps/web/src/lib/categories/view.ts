// Pure logic of the category screens: list order, indent, the add dialog's checks, the picker's search and the tags a parent allows.
import type { CategoryAccount, CategoryList, CategoryListDTO, TaxTag } from './types';

/** The group roots are not rows on the wire; the screens draw them as shaded rows, so they are added here. A read-only account with no tax treatment is the legacy bucket. */
export function listOf(dto: CategoryListDTO): CategoryList {
  const accounts: CategoryAccount[] = [];
  for (const g of dto.groups) {
    accounts.push({ id: g.id, number: g.number, name: g.name, parentId: null, taxTag: null, postable: false, group: g.key, canParent: true, canRename: false, isGroup: true });
    for (const a of g.accounts) accounts.push({ ...a, group: g.key, systemKey: a.canRename ? null : a.taxTag === null ? 'legacy_expenses' : 'gain' });
  }
  return { accounts, tags: dto.tags };
}

/** Text order of the number is tree order (ruling Addendum 2): `-` sorts below every digit, so a plain code-unit compare is right. */
export const byNumber = (a: { number: string }, b: { number: string }): number => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0);

export type Row = CategoryAccount & { depth: number };

/** Rows in number order, each with its depth below the group (a level-1 category is 0). */
export function rowsOf(list: CategoryList): Row[] {
  const byId = new Map(list.accounts.map((a) => [a.id, a]));
  const depthOf = (a: CategoryAccount): number => {
    let d = 0;
    for (let p = a.parentId ? byId.get(a.parentId) : undefined; p && !p.isGroup; p = p.parentId ? byId.get(p.parentId) : undefined) d++;
    return d;
  };
  return [...list.accounts].sort(byNumber).map((a) => ({ ...a, depth: a.isGroup ? 0 : depthOf(a) }));
}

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

/** The picker's search: any word of the name, case-insensitive, in number order; the number also matches. An empty query keeps all. */
export function searchAccounts<T extends { number: string; name: string }>(items: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (it: T): boolean => {
    const name = it.name.toLowerCase().split(/\s+/);
    return words.every((w) => name.some((n) => n.startsWith(w)) || it.number.startsWith(w));
  };
  return [...items].filter(hit).sort(byNumber);
}
