// The two hand-entry routes (ruling §4). An error body is a code plus the few fields §4 names; nothing the service sends is ever shown.
import type { PostedBy, Side } from '../transactions/types';
import type { DuplicateCandidate } from './types';

export type SentLine = { accountId: string; side: Side; amount: string; memo: string | null };
export type EntryBody = { kind: 'entry'; postingDate: string; description: string; lines: SentLine[] };
export type OpeningBody = { kind: 'opening'; accountId: string; postingDate: string; amount: string };
export type Direction = 'increase' | 'decrease';
export type AdjustmentBody = { kind: 'adjustment'; custodialAccountId: string; direction: Direction; amount: string; postingDate: string; reason: string; offsetAccountId: string | null };
export type CorrectAdjustmentBody = Omit<AdjustmentBody, 'custodialAccountId'>;
export type CorrectOpeningBody = { kind: 'opening'; postingDate: string; amount: string };
/** POLY-219: an imported entry's correction; the bank lines are never sent (ruling §4, M5). */
export type ImportBody = { kind: 'import'; description: string; lines: SentLine[] };

type Posted = { entryId: string; journalNumber: string };
/** What the toast says of the entry just posted. */
export type Summary = { text: string; amount: string };
export type JournalAnswer = {
  status: number;
  code: string | null;
  line?: number;
  /** before_feed: the day the account's imports start. */
  feedStart?: string;
  /** before_feed: whether the bound is the start of a feed or an entry by hand. */
  bound?: 'feed' | 'entry';
  journalNumber?: string;
  by?: PostedBy;
  at?: string;
  posted?: Posted;
  reversal?: Posted;
  replacement?: Posted;
  /** POLY-222: the k-th group sent, on a 422 about its category. */
  group?: number;
  /** POLY-222: the new entries of an ungroup, in group order. */
  entries?: Posted[];
  /** POLY-223: a combine's reversals, in original order, and the combined entry. */
  reversals?: Posted[];
  entry?: Posted;
};

const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
const posted = (v: unknown): Posted | undefined => {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const [entryId, journalNumber] = [text(r.entryId), text(r.journalNumber)];
  return entryId && journalNumber ? { entryId, journalNumber } : undefined;
};
function by(v: unknown): PostedBy | undefined {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  if (r.kind === 'member' && typeof r.name === 'string') return { kind: 'member', name: r.name };
  return r.kind === 'former' || r.kind === 'manager' ? { kind: r.kind } : undefined;
}

async function send(path: string, body: unknown, fetcher: typeof fetch): Promise<JournalAnswer> {
  try {
    const r = await fetcher(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return {
      status: r.status,
      code: text(data.code) ?? null,
      line: typeof data.line === 'number' ? data.line : undefined,
      feedStart: text(data.feedStart),
      bound: data.bound === 'feed' || data.bound === 'entry' ? data.bound : undefined,
      journalNumber: text(data.journalNumber),
      by: by(data.by),
      at: text(data.at),
      posted: posted(data),
      reversal: posted(data.reversal),
      replacement: posted(data.replacement),
      group: typeof data.group === 'number' ? data.group : undefined,
      entries: Array.isArray(data.entries) ? data.entries.map(posted).filter((e): e is Posted => e !== undefined) : undefined,
      reversals: Array.isArray(data.reversals) ? data.reversals.map(posted).filter((e): e is Posted => e !== undefined) : undefined,
      entry: posted(data.entry),
    };
  } catch {
    return { status: 0, code: null };
  }
}

const base = (entityId: string) => `/api/v1/entities/${encodeURIComponent(entityId)}/journal-entries`;

export const sendEntry = (entityId: string, body: EntryBody | OpeningBody | AdjustmentBody, fetcher: typeof fetch = fetch) => send(base(entityId), body, fetcher);
export const sendCorrection = (entityId: string, entryId: string, body: EntryBody | CorrectOpeningBody | CorrectAdjustmentBody | ImportBody, fetcher: typeof fetch = fetch) =>
  send(`${base(entityId)}/${encodeURIComponent(entryId)}/correct`, body, fetcher);

/** POLY-222 §5: ungroup an imported entry. The body names which bank transactions go together and nothing else about a bank line. */
export const sendUngroup = (entityId: string, entryId: string, body: { groups: { rawTransactionIds: string[]; description: string; accountId: string }[] }, fetcher: typeof fetch = fetch) =>
  send(`${base(entityId)}/${encodeURIComponent(entryId)}/ungroup`, body, fetcher);

/** POLY-223 §4: combine posted imported entries. The body names the originals, the description and the manager's lines; never a bank line. */
export const sendCombine = (entityId: string, body: { entryIds: string[]; description: string; lines: SentLine[] }, fetcher: typeof fetch = fetch) =>
  send(`${base(entityId)}/combine`, body, fetcher);

const isCandidate = (v: unknown): v is DuplicateCandidate => {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return typeof r.rawTransactionId === 'string' && typeof r.date === 'string' && typeof r.payee === 'string' && typeof r.amount === 'string' && (r.status === 'review' || r.status === 'posted');
};

/**
 * The advisory duplicate check (ruling R10): one GET per field commit or Post press, never per keystroke (SC10). Any failure answers "none": the check is advice, never a gate.
 */
export async function sendDuplicates(
  entityId: string,
  custodialId: string,
  q: { date: string; direction: Direction; amount: string },
  fetcher: typeof fetch = fetch,
): Promise<DuplicateCandidate[]> {
  const qs = new URLSearchParams({ date: q.date, direction: q.direction, amount: q.amount });
  try {
    const r = await fetcher(`/api/v1/entities/${encodeURIComponent(entityId)}/custodial-accounts/${encodeURIComponent(custodialId)}/duplicates?${qs}`);
    if (!r.ok) return [];
    const data = (await r.json().catch(() => null)) as { candidates?: unknown } | null;
    return Array.isArray(data?.candidates) ? data.candidates.filter(isCandidate) : [];
  } catch {
    return [];
  }
}
