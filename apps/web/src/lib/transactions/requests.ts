// The four routes (ruling §5, addenda 5, 7 and 8). Bank lines are derived by the server and never sent.
import { cents, decimal } from './money';
import { opposite } from './list';
import type { ManagerLine, ReviewRow, Submit } from './types';

export type Answer = { status: number; code: string | null; gate?: string; journalNumber?: string; results?: RowResult[]; feedStart?: string; feedEnd?: string };

/** One row's outcome from post-selected (seceng D40). */
export type RowResult = { rawTransactionId: string; status: string; journalNumber?: string; gate?: string; code?: string; postedBy?: unknown };

const text = (v: unknown) => (typeof v === 'string' ? v : undefined);

async function send(method: 'PUT' | 'POST' | 'DELETE', path: string, body: unknown, fetcher: typeof fetch): Promise<Answer> {
  try {
    const r = await fetcher(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return {
      status: r.status,
      code: text(data.code) ?? null,
      gate: text(data.gate),
      journalNumber: text(data.journalNumber),
      feedStart: text(data.feedStart),
      feedEnd: text(data.feedEnd),
      results: Array.isArray(data.results) ? (data.results as RowResult[]) : undefined,
    };
  } catch {
    return { status: 0, code: null };
  }
}

/** "JE-000216" from the ledger's bare number. */
export const journalId = (journalNumber: string) => `JE-${journalNumber.padStart(6, '0')}`;

const base = (entityId: string) => `/api/v1/entities/${encodeURIComponent(entityId)}`;
const seen = (r: ReviewRow) => ({ rawTransactionId: r.rawTransactionId, draftVersion: r.draftVersion, amount: r.amount, postedDate: r.postedDate });

export const saveDraft = (entityId: string, row: ReviewRow, s: Submit, fetcher: typeof fetch = fetch) =>
  send(
    'PUT',
    `${base(entityId)}/drafts/${encodeURIComponent(row.rawTransactionId)}`,
    { draftVersion: row.draftVersion, lines: s.lines, memo: s.memo === row.payee || s.memo.trim() === '' ? null : s.memo, ...(s.createRule ? { createRule: true } : {}) },
    fetcher,
  );

export const postEntry = (entityId: string, rows: ReviewRow[], lines: ManagerLine[], memo: string, createRule: boolean, fetcher: typeof fetch = fetch) =>
  send('POST', `${base(entityId)}/drafts/post`, { rows: rows.map(seen), lines, ...(memo.trim() === '' ? {} : { memo }), ...(createRule ? { createRule: true } : {}) }, fetcher);

/** The one line a ready row shows: its saved line, or the rule's for the whole amount opposite the bank line. */
function shownLine(r: ReviewRow): ManagerLine {
  if (r.proposal.kind === 'saved') {
    const { accountId, side, amount, memo } = r.proposal.lines[0]!;
    return { accountId, side, amount, memo };
  }
  const n = cents(r.amount);
  return { accountId: r.proposal.kind === 'rule' || r.proposal.kind === 'provider_category' ? r.proposal.accountId : null, side: opposite(r.amount), amount: decimal(n < 0n ? -n : n), memo: null };
}

/** What the person saw of a ready row: the rule or the saved line that fills it (D36). */
export function selectedRow(r: ReviewRow) {
  const p = r.proposal;
  // A bank-suggested row sends the mapping it showed (S27): the server answers `changed` when the mapping, a rule or the account moved since.
  const basis =
    p.kind === 'rule'
      ? { kind: 'rule' as const, ruleId: p.ruleId, ruleVersion: p.ruleVersion, accountId: p.accountId }
      : p.kind === 'provider_category'
        ? { kind: 'provider_category' as const, mapId: p.mapId, mapVersion: p.mapVersion, accountId: p.accountId }
        : { kind: 'saved' as const, line: shownLine(r) };
  return { ...seen(r), basis };
}

/** A row's own Post: one entry on the dialog's route, carrying the basis the row shows (addendum 8). */
export const postInline = (entityId: string, row: ReviewRow, fetcher: typeof fetch = fetch) =>
  send('POST', `${base(entityId)}/drafts/post`, { rows: [selectedRow(row)], lines: [shownLine(row)], ...(row.memo === null ? {} : { memo: row.memo }) }, fetcher);

export const postSelected = (entityId: string, rows: ReviewRow[], fetcher: typeof fetch = fetch) =>
  send('POST', `${base(entityId)}/drafts/post-selected`, { rows: rows.map(selectedRow) }, fetcher);

export const removeRule = (entityId: string, ruleId: string, version: number, fetcher: typeof fetch = fetch) =>
  send('DELETE', `${base(entityId)}/rules/${encodeURIComponent(ruleId)}?version=${version}`, undefined, fetcher);
