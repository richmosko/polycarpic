// Move feed start (DESIGN § Custodial accounts and their feeds, Move feed start; POLY-220 ruling §5 and addendum 2 §6): the rules the dialog checks live, its words, and its requests.
import { longDate } from '../transactions/format';
import { journalId } from '../transactions/requests';
import { dayAfter, type FeedFacts } from './feed';

export type Range = { min: string | null; max: string };

/** The dates the new start may take: after the latest entry by hand, no later than the first posted import (or today). */
export function moveRange(f: FeedFacts, today: string): Range {
  const max = f.firstPostedImport && f.firstPostedImport < today ? f.firstPostedImport : today;
  return { min: f.latestHand ? dayAfter(f.latestHand.date) : null, max };
}

export type MoveProblem = { kind: 'early' | 'late' | 'future' | 'none'; text: string | null };

export function moveProblem(name: string, f: FeedFacts, date: string, today: string): MoveProblem {
  if (date === '') return { kind: 'none', text: null };
  if (date > today) return { kind: 'future', text: 'Choose today or an earlier date.' };
  const r = moveRange(f, today);
  if (r.min && date < r.min) {
    const h = f.latestHand!;
    return { kind: 'early', text: `Choose a date after ${longDate(h.date)}: ${name} has entries by hand up to then, the latest ${journalId(h.journalNumber)}. To start the feed earlier, correct or remove those entries first.` };
  }
  if (f.firstPostedImport && date > f.firstPostedImport) {
    return { kind: 'late', text: `Choose ${longDate(f.firstPostedImport)} or earlier: ${name} has posted imports from ${longDate(f.firstPostedImport)}. A day kept by hand can’t hold a posted bank transaction.` };
  }
  return { kind: 'none', text: null };
}

const span = (s: { from: string | null; to: string | null }) => (s.from && s.to && s.from !== s.to ? `${longDate(s.from)} to ${longDate(s.to)}` : s.from ? longDate(s.from) : '');

export const MOVE_COPY = {
  title: 'Move feed start',
  nowHelp: (name: string, f: FeedFacts) =>
    `The first day ${name}’s imports count from (the bank feed’s start date).${f.latestHand ? ` Entries by hand run to ${longDate(f.latestHand.date)};` : ''}${f.firstPostedImport ? ` the first posted import is dated ${longDate(f.firstPostedImport)}.` : ' nothing is posted from the feed yet.'}`,
  newHelp: (f: FeedFacts) =>
    `${f.latestHand ? `After ${longDate(f.latestHand.date)}, its latest entry by hand` : 'Any day up to today'}${f.firstPostedImport ? `, and no later than ${longDate(f.firstPostedImport)}, its first posted import, so no day holds both.` : '.'}`,
  reasonHelp: 'Why the feed should start on another day, for whoever reads the books later. It is kept with the move on the account’s card.',
  reasonEmpty: 'Enter a reason.',
  stepUpLine: 'Moving a feed start asks for multi-factor authentication (MFA) first.',
  stepUpAction: (name: string, date: string) => `Moving ${name}’s feed start to ${longDate(date)}`,
  hints: { date: 'Choose a new feed start to move it.', badDate: 'Fix the new feed start to move it.', reason: 'Enter a reason to move it.' },
  moving: 'Moving…',
  toast: (name: string, date: string, waiting: number) => `${name}’s feed start is now ${longDate(date)}.${waiting > 0 ? ` ${waiting} ${waiting === 1 ? 'transaction is' : 'transactions are'} waiting in For review.` : ''}`,
  offered: (s: Side, source: string) => ({ lead: `${s.count} ${s.count === 1 ? 'transaction' : 'transactions'} ${source} sent, dated ${span(s)}, ${s.count === 1 ? 'is' : 'are'} offered in For review.`, rest: ' Until now they were kept but not offered.' }),
  nothingOffered: (source: string, from: string, to: string) => ({ lead: 'Nothing new is offered in For review.', rest: ` ${source} sent nothing dated ${longDate(from)} to ${longDate(to)}.` }),
  stopped: (s: Side) => ({ lead: `${s.count} ${s.count === 1 ? 'transaction' : 'transactions'} waiting in For review, dated ${span(s)}, ${s.count === 1 ? 'is' : 'are'} no longer offered.`, rest: ' They are kept, not deleted, and come back if the feed start moves back.' }),
  lastHand: (date: string) => `The new last day for entries by hand is ${longDate(date)}.`,
  kept: { lead: 'The move is kept on its card', rest: ' with who made it, when, the two dates and the reason.' },
} as const;

/** The refusal notes at the top of the dialog (DESIGN #move-refused-*). `date` is the one the answer names (addendum 2 §6). */
export function moveRefusal(status: number, code: string | null, name: string, date: string | null): { text: string; closeOnly: boolean } {
  if (status === 409 && code === 'hand_entry_after') return { text: `An entry by hand dated ${date ? longDate(date) : 'later'} was posted on ${name} after this opened, so the feed start must be after it. Choose a later date.`, closeOnly: false };
  if (status === 409 && code === 'import_posted') return { text: `An import dated ${date ? longDate(date) : 'earlier'} was posted on ${name} after this opened, so the feed start can’t move past it. Choose ${date ? longDate(date) : 'an earlier date'} or earlier.`, closeOnly: false };
  if (status === 409 && code === 'feed_overlap') return { text: `The new start reaches into an earlier feed of ${name}. Choose a later date.`, closeOnly: false };
  if (status === 422 && code === 'future_date') return { text: 'The new start is after today. Choose today or an earlier date.', closeOnly: false };
  if (status === 403 || status === 404) return { text: 'You’re no longer a manager here, so nothing was changed. Close this.', closeOnly: true };
  if (status === 0) return { text: `The server didn’t answer, so we can’t tell whether the feed start moved. Close this and read ${name}’s card before you try again.`, closeOnly: true };
  return { text: 'Something went wrong on our side, so nothing was changed. Try again, and reload the page if it happens again.', closeOnly: false };
}

export type MoveAnswer = { status: number; code: string | null; date: string | null; feedStart: string | null };

async function call(method: 'GET' | 'POST', path: string, body: unknown, fetcher: typeof fetch): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const r = await fetcher(path, method === 'GET' ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, data: ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown> };
  } catch {
    return { status: 0, data: {} };
  }
}
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const base = (entity: string, custodial: string) => `/api/v1/entities/${encodeURIComponent(entity)}/custodial-accounts/${encodeURIComponent(custodial)}/feed-start`;

export async function sendMove(entity: string, custodial: string, date: string, reason: string, fetcher: typeof fetch = fetch): Promise<MoveAnswer> {
  const r = await call('POST', base(entity, custodial), { date, reason }, fetcher);
  return { status: r.status, code: str(r.data.code), date: str(r.data.date), feedStart: str(r.data.feedStart) };
}

/** What a move to `date` would change; null when it could not be read (the dialog then shows no counts). */
export type Side = { count: number; from: string | null; to: string | null };

export async function readPreview(entity: string, custodial: string, date: string, fetcher: typeof fetch = fetch): Promise<{ offered: Side; stopped: Side } | null> {
  const r = await call('GET', `${base(entity, custodial)}?date=${encodeURIComponent(date)}`, undefined, fetcher);
  const side = (v: unknown): Side | null => {
    const o = v as { count?: unknown; from?: unknown; to?: unknown } | null;
    return o && typeof o.count === 'number' && (o.from === null || typeof o.from === 'string') && (o.to === null || typeof o.to === 'string') ? { count: o.count, from: o.from, to: o.to } : null;
  };
  const offered = side(r.data.offered);
  const stopped = side(r.data.stopped);
  return r.status === 200 && offered && stopped ? { offered, stopped } : null;
}
