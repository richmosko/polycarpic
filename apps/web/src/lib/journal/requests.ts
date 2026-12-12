// The two hand-entry routes (ruling §4). An error body is a code plus the few fields §4 names; nothing the service sends is ever shown.
import type { PostedBy, Side } from '../transactions/types';

export type SentLine = { accountId: string; side: Side; amount: string; memo: string | null };
export type EntryBody = { kind: 'entry'; postingDate: string; description: string; lines: SentLine[] };
export type OpeningBody = { kind: 'opening'; accountId: string; postingDate: string; amount: string };
export type CorrectOpeningBody = { kind: 'opening'; postingDate: string; amount: string };

type Posted = { entryId: string; journalNumber: string };
/** What the toast says of the entry just posted. */
export type Summary = { text: string; amount: string };
export type JournalAnswer = {
  status: number;
  code: string | null;
  line?: number;
  journalNumber?: string;
  by?: PostedBy;
  at?: string;
  posted?: Posted;
  reversal?: Posted;
  replacement?: Posted;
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
      journalNumber: text(data.journalNumber),
      by: by(data.by),
      at: text(data.at),
      posted: posted(data),
      reversal: posted(data.reversal),
      replacement: posted(data.replacement),
    };
  } catch {
    return { status: 0, code: null };
  }
}

const base = (entityId: string) => `/api/v1/entities/${encodeURIComponent(entityId)}/journal-entries`;

export const sendEntry = (entityId: string, body: EntryBody | OpeningBody, fetcher: typeof fetch = fetch) => send(base(entityId), body, fetcher);
export const sendCorrection = (entityId: string, entryId: string, body: EntryBody | CorrectOpeningBody, fetcher: typeof fetch = fetch) =>
  send(`${base(entityId)}/${encodeURIComponent(entryId)}/correct`, body, fetcher);
