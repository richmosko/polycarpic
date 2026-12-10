// Bank categories (ruling Addendum 4 (B)): the wire shapes and the one PUT. Browser-safe. Bank-supplied text is plain text only, never markup.
import type { ProviderCategoryItem } from '@poly/ledger/chart';

/** The wire item; a mapping whose account no longer takes postings comes with no account, and reads as Not mapped (the version is still the one to send). */
export type BankItem = ProviderCategoryItem;
export type BankList = { items: BankItem[]; canEdit: boolean };

export type MapAnswer =
  | { kind: 'saved'; mapId: string; mapVersion: number }
  | { kind: 'cleared' }
  | { kind: 'stale' }
  | { kind: 'cap' }
  | { kind: 'bad_account' }
  | { kind: 'sign-in' }
  | { kind: 'refused' }
  | { kind: 'failed'; noAnswer: boolean };

/** The most mappings one entity holds (ruling Addendum 2, 23514 at 500). */
export const MAP_CAP = 500;

export const keyOf = (i: { provider: string; providerCategory: string }): string => `${i.provider}\u0000${i.providerCategory}`;

export async function putMapping(
  entityId: string,
  body: { provider: string; providerCategory: string; accountId: string | null; mapVersion?: number },
  fetcher: typeof fetch = fetch,
): Promise<MapAnswer> {
  try {
    const r = await fetcher(`/api/v1/entities/${encodeURIComponent(entityId)}/provider-categories`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data: unknown = await r.json().catch(() => null);
    const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    if (r.status === 200) return typeof rec.mapId === 'string' && typeof rec.mapVersion === 'number' ? { kind: 'saved', mapId: rec.mapId, mapVersion: rec.mapVersion } : { kind: 'cleared' };
    if (r.status === 401) return { kind: 'sign-in' };
    if (r.status === 404) return { kind: 'refused' };
    if (r.status === 409 && rec.code === 'stale') return { kind: 'stale' };
    if (r.status === 422 && rec.code === 'bad_account') return { kind: 'bad_account' };
    if (rec.code === 'range_full' || rec.code === 'cap') return { kind: 'cap' };
    return { kind: 'failed', noAnswer: false };
  } catch {
    return { kind: 'failed', noAnswer: true };
  }
}

/** The version a save of this row must send: the one the row's last save answered with while the re-read list has not arrived (`null` after a clear: no map), else the listed map's. */
export const versionFor = (it: BankItem, answered: Record<string, number | null>): number | undefined => {
  const k = keyOf(it);
  return k in answered ? (answered[k] ?? undefined) : it.map?.mapVersion;
};
