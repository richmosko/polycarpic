// Which days a hand entry may name on a locked custodial account (DESIGN § Custodial accounts and their feeds, Entries by hand; POLY-220 H1).
// A range is half-open: `start` is its first covered day, `end` the first day kept by hand again (null while the feed is open).
import { dayBefore } from '../custodial/feed';
import { longDate } from '../transactions/format';

export type Span = { start: string; end: string | null };

/** The range that covers `date`, or null when the account keeps that day by hand. */
export function coveredSpan(ranges: readonly Span[], date: string): Span | null {
  return ranges.find((r) => r.start <= date && (r.end === null || date < r.end)) ?? null;
}

/** The note under an option in the picker: the days the account takes. */
export function daysNote(ranges: readonly Span[]): string {
  if (ranges.length === 0) return 'By hand, no feed';
  const first = ranges[0]!;
  const open = ranges.find((r) => r.end === null);
  const last = ranges.at(-1)!;
  if (open && ranges.length === 1) return `By hand before ${longDate(open.start)}, its feed start`;
  if (open) return `By hand before ${longDate(first.start)} and between feeds`;
  return `By hand before ${longDate(first.start)} and from ${longDate(last.end!)}`;
}

/** The latest day an entry on the account may be dated when the account has an open feed: the day before its start. Null otherwise. */
export function entryCap(ranges: readonly Span[]): string | null {
  const open = ranges.find((r) => r.end === null);
  return open ? dayBefore(open.start) : null;
}

export const dateHelp = (account: string, start: string): string =>
  `The day it happened. ${account} takes entries by hand dated before ${longDate(start)}, its feed start; from then on its feed fills it.`;
const choose = (s: Span) => (s.end === null ? `a date before ${longDate(s.start)}` : `a date before ${longDate(s.start)} or from ${longDate(s.end)}`);
export const dateError = (account: string, s: Span): string =>
  s.end === null ? `Choose a date before ${longDate(s.start)}: from then on ${account}’s entries come from its feed.` : `Choose ${choose(s)}: ${account}’s feed covered the days between.`;
export const lineInFeedHelp = (account: string, s: Span): string =>
  s.end === null
    ? `${account} takes entries by hand dated before ${longDate(s.start)}, its feed start. Choose an earlier date, or another account.`
    : `${account} takes entries by hand ${choose(s).replace('a date ', '')}. Choose another date, or another account.`;
export const feedHint = (s: Span, line: number | null): string => (line === null ? `Choose ${choose(s)} to post.` : `Choose ${choose(s)}, or another account for line ${line}, to post.`);
