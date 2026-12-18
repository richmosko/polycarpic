// The Connections page's requests. An error body is a code and nothing else: the page maps the code to the drawn words and shows nothing the
// service sends (as lib/entities/api.ts).
import { depthOf, parseAccounts, parseConnections, type ConnectionsView, type MappedAccount } from './types';

export type Answer<T = null> = { status: number; code: string | null; body: T };

const base = (entity: string) => `/api/v1/entities/${encodeURIComponent(entity)}`;

async function call(method: string, path: string, body: unknown, fetcher: typeof fetch): Promise<{ status: number; code: string | null; data: unknown }> {
  try {
    const r = await fetcher(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data: unknown = await r.json().catch(() => null);
    const code = data && typeof data === 'object' ? (data as { code?: unknown }).code : null;
    return { status: r.status, code: typeof code === 'string' ? code : null, data };
  } catch {
    return { status: 0, code: null, data: null };
  }
}

/** The list; null when it could not be read or is not the shape the page draws. */
export async function readConnections(entity: string, fetcher: typeof fetch = fetch): Promise<ConnectionsView | null> {
  const r = await call('GET', `${base(entity)}/connections`, undefined, fetcher);
  if (r.status !== 200) return null;
  return parseConnections(r.data);
}

export type Linked = { connectionId: string; accounts: MappedAccount[]; historyDays: number | null };

export async function linkConnection(entity: string, provider: string, fetcher: typeof fetch = fetch): Promise<Answer<Linked | null>> {
  const r = await call('POST', `${base(entity)}/connections`, { provider }, fetcher);
  const d = r.data as { connection?: { id?: unknown; historyDays?: unknown }; accounts?: unknown } | null;
  const id = d?.connection?.id;
  const accounts = parseAccounts(d?.accounts);
  // A 201 whose accounts are not the shape is no link the page can draw: the dialog shows its error, and the list read afterwards shows what exists.
  const ok = r.status === 201 && typeof id === 'string' && accounts !== null;
  return { status: r.status, code: r.code, body: ok ? { connectionId: id, accounts, historyDays: depthOf(d?.connection?.historyDays) } : null };
}

/** Where a refused map names the day that refused it: `hand_entry_after` carries the latest entry by hand and its Journal ID. */
export type MapRefusal = { date: string | null; journalNumber: string | null };

/** One PATCH per provider account. `feedStart` goes only when the map opens a feed (POLY-220 §5: the body is strict, `tracked` is not sent). */
export async function mapProviderAccount(entity: string, account: string, custodialAccountId: string | null, feedStart?: string, fetcher: typeof fetch = fetch): Promise<Answer<MapRefusal | null>> {
  const r = await call('PATCH', `${base(entity)}/provider-accounts/${encodeURIComponent(account)}`, feedStart ? { custodialAccountId, feedStart } : { custodialAccountId }, fetcher);
  const d = r.data as { date?: unknown; journalNumber?: unknown } | null;
  const refusal = r.status === 409 && typeof d?.date === 'string' ? { date: d.date, journalNumber: typeof d.journalNumber === 'string' ? d.journalNumber : null } : null;
  return { status: r.status, code: r.code, body: refusal };
}

export async function unlinkConnection(entity: string, connection: string, fetcher: typeof fetch = fetch): Promise<Answer> {
  const r = await call('DELETE', `${base(entity)}/connections/${encodeURIComponent(connection)}`, undefined, fetcher);
  return { status: r.status, code: r.code, body: null };
}

export const needsStepUp = (a: { status: number; code: string | null }): boolean => a.status === 403 && a.code === 'step_up_required';
