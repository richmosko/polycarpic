// Transfers between profiles (POLY-202). One declaration in a TransferBook yields both legs: the send on the sending profile's account,
// the arrival on the receiving one's, 1 to 3 business days later. Both legs are pure functions of the book, the transfer and their own
// date: the arrival side looks back over the longest lag to find the sends that arrive today, so a range holding only the arrival has it.
import { addDays, between, draw, isWeekend, lands } from './calendar.ts';
import type { CrossTransfer, TransferBook } from './profile.ts';

/** The lag in business days is 1 to 3; three business days back from a Monday is the Wednesday before, five calendar days. */
export const MIN_LAG_BUSINESS_DAYS = 1;
export const MAX_LAG_BUSINESS_DAYS = 3;
const LOOKBACK_CALENDAR_DAYS = 5;

/** The next business day on or after `date`. */
export const rollToBusinessDay = (date: string): string => {
  let d = date;
  while (isWeekend(d)) d = addDays(d, 1);
  return d;
};

export const addBusinessDays = (date: string, n: number): string => {
  let d = date;
  for (let left = n; left > 0; ) {
    d = addDays(d, 1);
    if (!isWeekend(d)) left -= 1;
  }
  return d;
};

/** Whether the declaration names `date` as a send date, before any roll to a business day. */
const scheduledOn = (book: TransferBook, t: CrossTransfer, date: string): boolean =>
  (t.dates?.includes(date) ?? false) || (t.schedule !== undefined && lands(book.seed, t.id, t.schedule, 0, date));

/** The scheduled dates whose send posts on `date`: the date itself, or the weekend days a Monday absorbs. Oldest first. */
export function sendsOn(book: TransferBook, t: CrossTransfer, date: string): string[] {
  if (isWeekend(date)) return [];
  const out: string[] = [];
  for (let k = 2; k >= 0; k--) {
    const origin = addDays(date, -k);
    if ((k === 0 || isWeekend(origin)) && rollToBusinessDay(origin) === date && scheduledOn(book, t, origin)) out.push(origin);
  }
  return out;
}

/** The business day a send posted on `sentDate` arrives, drawn from the book's seed, the transfer and the send date. */
export const arrivalOf = (book: TransferBook, t: CrossTransfer, sentDate: string): string =>
  addBusinessDays(sentDate, between(MIN_LAG_BUSINESS_DAYS, MAX_LAG_BUSINESS_DAYS, draw(book.seed, 'lag', t.id, sentDate)));

export interface CrossLegRow {
  /** Unique per account and day: the transfer id and the scheduled date it comes from. */
  key: string;
  transferId: string;
  side: 'out' | 'in';
  payee: string;
  /** Signed: negative on the sending account. */
  amountCents: number;
}

/** Whether a send on `sent` belongs to the book: both its legs (or, for one that never arrives, its send) fall inside the book's history. */
const inBook = (book: TransferBook, t: CrossTransfer, sent: string): boolean =>
  sent >= book.historyFrom && (t.arrives === false ? sent : arrivalOf(book, t, sent)) <= book.historyTo;

/** The cross-profile legs one account of one profile has on one day. */
export function crossLegsOn(persona: string, book: TransferBook | undefined, ref: string, date: string): CrossLegRow[] {
  if (!book) return [];
  const out: CrossLegRow[] = [];
  for (const t of book.transfers) {
    if (t.from.persona === persona && t.from.accountRef === ref && inBook(book, t, date)) {
      for (const origin of sendsOn(book, t, date)) out.push({ key: `${t.id}@${origin}`, transferId: t.id, side: 'out', payee: t.from.payee, amountCents: -t.amountCents });
    }
    if (t.to.persona === persona && t.to.accountRef === ref && t.arrives !== false && !isWeekend(date)) {
      for (let back = LOOKBACK_CALENDAR_DAYS; back >= 1; back--) {
        const sent = addDays(date, -back);
        if (arrivalOf(book, t, sent) !== date || !inBook(book, t, sent)) continue;
        for (const origin of sendsOn(book, t, sent)) out.push({ key: `${t.id}@${origin}`, transferId: t.id, side: 'in', payee: t.to.payee, amountCents: t.amountCents });
      }
    }
  }
  return out;
}
