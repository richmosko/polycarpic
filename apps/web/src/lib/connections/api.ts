// The Connections page's requests. An error body is a code and nothing else: the page maps the code to the drawn words and shows nothing the
// service sends (as lib/entities/api.ts).
import { depthOf, parseAccounts, parseConnections, parseSchedule, type ConnectionsView, type MappedAccount, type Schedule, type ScheduleView } from './types';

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

/**
 * POLY-221 C1: "Add a new account" for one provider account, in one PATCH: the server adds the custodial account and maps it in one transaction, and a
 * replay after a lost answer answers the mapping that stands. `custodialId` is the account it now goes to, on a 200.
 */
export async function createAndMap(entity: string, account: string, create: unknown, feedStart?: string, fetcher: typeof fetch = fetch): Promise<Answer<MapRefusal | null> & { custodialId: string | null; storedStart: string | null }> {
  const r = await call('PATCH', `${base(entity)}/provider-accounts/${encodeURIComponent(account)}`, feedStart ? { create, feedStart } : { create }, fetcher);
  const d = r.data as { date?: unknown; journalNumber?: unknown; custodialAccountId?: unknown; feedStart?: unknown } | null;
  const refusal = r.status === 409 && typeof d?.date === 'string' ? { date: d.date, journalNumber: typeof d.journalNumber === 'string' ? d.journalNumber : null } : null;
  // 409 `already_linked`: the first answer was lost; the account it added and the feed start it stored.
  const already = r.status === 409 && r.code === 'already_linked';
  return {
    status: r.status,
    code: r.code,
    body: refusal,
    custodialId: (r.status === 200 || already) && typeof d?.custodialAccountId === 'string' ? d.custodialAccountId : null,
    storedStart: already && typeof d?.feedStart === 'string' ? d.feedStart : null,
  };
}

export async function unlinkConnection(entity: string, connection: string, fetcher: typeof fetch = fetch): Promise<Answer> {
  const r = await call('DELETE', `${base(entity)}/connections/${encodeURIComponent(connection)}`, undefined, fetcher);
  return { status: r.status, code: r.code, body: null };
}

export const needsStepUp = (a: { status: number; code: string | null }): boolean => a.status === 403 && a.code === 'step_up_required';

/**
 * POLY-204 Sync now. 202 answers `requestedAt` (a new request, or the one already pending); 429 `provider_limit` answers `retryAt`, the time the
 * provider's allowance frees. Every other answer is a status and a code.
 */
export type SyncAnswer = { requestedAt: string } | { retryAt: string } | null;
const isoOf = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
export async function syncConnection(entity: string, connection: string, fetcher: typeof fetch = fetch): Promise<Answer<SyncAnswer>> {
  // Every changing /api/v1 request is JSON (hooks.server.ts, 415 otherwise); the route reads no body, so it is empty.
  const r = await call('POST', `${base(entity)}/connections/${encodeURIComponent(connection)}/sync`, {}, fetcher);
  const d = r.data as { requestedAt?: unknown; retryAt?: unknown } | null;
  const requestedAt = r.status === 202 ? isoOf(d?.requestedAt) : null;
  const retryAt = r.status === 429 && r.code === 'provider_limit' ? isoOf(d?.retryAt) : null;
  return { status: r.status, code: r.code, body: requestedAt ? { requestedAt } : retryAt ? { retryAt } : null };
}

/** The entity's import schedule; null when it could not be read or is not the shape. */
export async function readSchedule(entity: string, fetcher: typeof fetch = fetch): Promise<ScheduleView | null> {
  const r = await call('GET', `${base(entity)}/import-schedule`, undefined, fetcher);
  return r.status === 200 ? parseSchedule(r.data) : null;
}

export async function writeSchedule(entity: string, schedule: Schedule, fetcher: typeof fetch = fetch): Promise<Answer<Schedule | null>> {
  const r = await call('PUT', `${base(entity)}/import-schedule`, { schedule }, fetcher);
  const saved = r.status === 200 ? parseSchedule({ ...(r.data as object), isDefault: false }) : null;
  return { status: r.status, code: r.code, body: saved?.schedule ?? null };
}
