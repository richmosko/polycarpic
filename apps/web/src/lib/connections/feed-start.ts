// The Feed start box under a mapping row (DESIGN § Custodial accounts and their feeds, Linking a feed). A provider account chosen for a custodial account
// with no open feed opens a feed there, so it needs a start: after the account's latest entry by hand and the end of its last feed, no later than today.
import { dayAfter } from '../custodial/feed';
import { longDate } from '../transactions/format';
import { journalId } from '../transactions/requests';

/** What the page knows of a custodial account the select offers (the connections load, ruling §4). */
export type FeedTarget = {
  /** The start of its open feed; the box is read-only text then, and no other provider account can choose it. */
  openStart: string | null;
  latestHand: { date: string; journalNumber: string } | null;
  /** The first day kept by hand after its last ended feed. */
  lastEnd: string | null;
  lastFeed: { start: string; end: string } | null;
};

export const NO_FEED_TARGET: FeedTarget = { openStart: null, latestHand: null, lastEnd: null, lastFeed: null };

/** The earliest day a new feed may start on: the day after the latest hand entry, and not before the last feed ended. */
export function feedStartMin(t: FeedTarget): string | null {
  const afterHand = t.latestHand ? dayAfter(t.latestHand.date) : null;
  if (afterHand && t.lastEnd) return afterHand > t.lastEnd ? afterHand : t.lastEnd;
  return afterHand ?? t.lastEnd;
}

/** The text under the field, by what the account holds. */
export function feedStartHelp(name: string, t: FeedTarget): string {
  const kept = 'Bank transactions dated before it are kept but not offered for posting.';
  if (t.lastFeed && t.lastEnd) {
    const hand = t.latestHand ? `After ${longDate(t.latestHand.date)}, ${name}’s latest entry by hand (${t.latestHand.journalNumber ? journalId(t.latestHand.journalNumber) : ''}). ` : '';
    return `${hand}Its earlier feed covered ${longDate(t.lastFeed.start)} to ${longDate(t.lastFeed.end)}; those days stay with that feed. Bank transactions dated before the new start are kept but not offered for posting.`;
  }
  if (t.latestHand) return `After ${longDate(t.latestHand.date)}, ${name}’s latest entry by hand (${t.latestHand.journalNumber ? journalId(t.latestHand.journalNumber) : ''}). ${kept}`;
  return `${name} has nothing posted, so any day up to today works. ${kept}`;
}

/** The error under the field, or null when the date is fine. */
export function feedStartProblem(name: string, t: FeedTarget, value: string, today: string): string | null {
  if (value === '') return `Choose a feed start for ${name}.`;
  if (value > today) return 'Choose today or an earlier date.';
  const min = feedStartMin(t);
  if (min && value < min) {
    if (t.latestHand && value <= t.latestHand.date) return `Choose a date after ${longDate(t.latestHand.date)}, the latest entry by hand on ${name}.`;
    return `Choose a date on or after ${longDate(min)}.`;
  }
  return null;
}

export const feedStartHint = (name: string): string => `Fix the feed start for ${name} to save.`;
export const feedStartHintEmpty = (name: string): string => `Choose a feed start for ${name} to save.`;
export const FEED_FIELD = {
  label: 'Feed start',
  open: (start: string, name: string) => `Feed start ${longDate(start)}. To change it, use Move feed start on ${name}’s card.`,
  stepUpLine: 'Saving a feed start asks for multi-factor authentication (MFA) if you haven’t confirmed it’s you in the last 5 minutes.',
  endStepUpLine: 'Ending a feed asks for multi-factor authentication (MFA) if you haven’t confirmed it’s you in the last 5 minutes.',
  stepUpAction: (name: string, start: string) => `Starting ${name}’s feed on ${longDate(start)}`,
  endStepUpAction: (name: string) => `Ending ${name}’s feed`,
  mapHelp: 'A tracked account’s transactions import into the custodial account you choose, from its feed start (the bank feed’s start date) on. Before that day its entries are kept by hand.',
} as const;

/** The caution note when Not tracked ends the account's feed: it takes entries by hand from the day after the latest transaction received. `lastRow` undefined: the day is not known to the page. */
export function endNote(name: string, start: string, lastRow: string | null | undefined): { lead: string; rest: string } {
  if (lastRow === undefined) return { lead: `Ends ${name}’s feed.`, rest: ' It takes entries by hand from the day after the latest transaction it received. The days before stay with the feed.' };
  if (lastRow === null) return { lead: `Ends ${name}’s feed.`, rest: ` It received nothing, so it takes entries by hand from ${longDate(start)}, its feed start.` };
  return { lead: `Ends ${name}’s feed.`, rest: ` It takes entries by hand from ${longDate(dayAfter(lastRow))}, the day after the latest transaction it received (${longDate(lastRow)}). ${longDate(start)} to ${longDate(lastRow)} stay with the feed.` };
}

/** The toast after an accepted unlink (DESIGN #unlinked): each ended feed's card and the day it takes entries by hand from. */
export function unlinkToast(provider: string, ended: { name: string; start: string; lastRow: string | null | undefined }[]): string {
  const days = ended.flatMap((e) => (e.lastRow === undefined ? [] : [`${e.name} takes entries by hand from ${longDate(e.lastRow === null ? e.start : dayAfter(e.lastRow))}.`]));
  return [`Unlinking ${provider}.`, ...days].join(' ');
}

/** The unlink confirmation's per-account consequence, replacing "Future imports stop" (DESIGN § Ending a feed). */
export function unlinkEndNote(name: string, start: string, lastRow: string | null | undefined): { lead: string; rest: string } {
  const tail = ' A feed linked later starts after its latest entry by hand.';
  if (lastRow === undefined) return { lead: `${name} goes back to entries by hand`, rest: ` the day after the latest transaction it received. Its feed covered the days from ${longDate(start)}; those days stay with the feed and take no entry by hand.${tail}` };
  if (lastRow === null) return { lead: `${name} goes back to entries by hand from ${longDate(start)},`, rest: ` its feed start: it received nothing.${tail}` };
  return {
    lead: `${name} goes back to entries by hand from ${longDate(dayAfter(lastRow))},`,
    rest: ` the day after the latest transaction it received (${longDate(lastRow)}). Its feed covered ${longDate(start)} to ${longDate(lastRow)}; those days stay with the feed and take no entry by hand.${tail}`,
  };
}
