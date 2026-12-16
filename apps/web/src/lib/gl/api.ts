// The General Ledger's browser reads: one entry, read when it is opened, and the Journal entries list. An answer other than 200 is a
// failure the screen words itself; a 401 sends the page to sign in.
import type { JournalList, LedgerEntry } from '@poly/ledger/chart';

export type Read<T> = { ok: true; data: T } | { ok: false; code: 'sign_in' | 'failed' };

async function get<T>(path: string, fetcher: typeof fetch): Promise<Read<T>> {
  try {
    const r = await fetcher(path, { headers: { accept: 'application/json' } });
    if (r.status === 401) return { ok: false, code: 'sign_in' };
    if (r.status !== 200) return { ok: false, code: 'failed' };
    return { ok: true, data: (await r.json()) as T };
  } catch {
    return { ok: false, code: 'failed' };
  }
}

const base = (entityId: string) => `/api/v1/entities/${encodeURIComponent(entityId)}/journal-entries`;

export const readEntry = (entityId: string, entryId: string, fetcher: typeof fetch = fetch) => get<LedgerEntry>(`${base(entityId)}/${encodeURIComponent(entryId)}`, fetcher);

export interface JournalParams {
  from: string | null;
  to: string | null;
  sort: string;
  page: number;
  size: number;
  focus: string | null;
}
export function journalPath(entityId: string, p: JournalParams): string {
  const q = new URLSearchParams();
  if (p.from) q.set('from', p.from);
  if (p.to) q.set('to', p.to);
  q.set('sort', p.sort);
  q.set('page', String(p.page));
  q.set('size', String(p.size));
  if (p.focus) q.set('focus', p.focus);
  return `${base(entityId)}?${q}`;
}
export const readJournal = (entityId: string, p: JournalParams, fetcher: typeof fetch = fetch) => get<JournalList>(journalPath(entityId, p), fetcher);
