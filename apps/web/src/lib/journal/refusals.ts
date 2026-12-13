// A refused hand-entry request in the drawn words (ruling §4's table and Addendum 1 SC7; DESIGN § Journal entries by hand, Server refusals).
import { clockTime } from '../transactions/format';
import { journalId } from '../transactions/requests';
import { longDate } from '../transactions/format';
import type { JournalAnswer } from './requests';

export type Mode = 'entry' | 'correct' | 'opening' | 'opening-correct' | 'adjust' | 'adjust-correct';

export type JournalRefusal = {
  /** "Not posted." or, with no answer, "No answer." */
  lead: string;
  text: string;
  /** Only Close is offered: the dialog is out of date. */
  closeOnly: boolean;
  /** Closing reloads the page. */
  reloads: boolean;
  /** The line whose account control is marked invalid, and the words under it. */
  line?: number;
  lineHelp?: string;
  /** before_feed: the As of field is marked invalid, with these words under it, and the cap moves to this day. */
  feedStart?: string;
  asOfHelp?: string;
  /** The bound is an entry by hand, not the start of a feed: no words about imports. */
  plain?: boolean;
  /** The server did not answer, so the list behind the dialog is read again (SC7). */
  unknown?: boolean;
};

const UNEXPECTED = 'Something went wrong on our side, so nothing was saved. Try again, and reload the page if it happens again.';
const INVALID = 'An entry needs 2 to 50 lines whose debits and credits match. Check the lines, then try again.';
const NO_ANSWER: Record<Mode, string> = {
  entry: 'The server didn’t answer, so we can’t tell whether it was posted. Check Posted before you try again.',
  correct: 'The server didn’t answer, so we can’t tell whether the correction was posted. Check Posted before you try again.',
  opening: 'The server didn’t answer, so we can’t tell whether the opening balance was posted. Check Posted before you try again.',
  'opening-correct': 'The server didn’t answer, so we can’t tell whether the correction was posted. Check Posted before you try again.',
  adjust: 'The server didn’t answer, so we can’t tell whether the adjustment was posted. Check Posted before you try again.',
  'adjust-correct': 'The server didn’t answer, so we can’t tell whether the correction was posted. Check Posted before you try again.',
};

export type Context = {
  /** The start of each of the account's feed ranges: a before_feed bound that is none of them is an entry by hand, not the feed (POLY-220 addendum 3). */
  feedStarts?: string[];
  entity: string;
  mode: Mode;
  /** "1100-004 Cash in the safe" for a line number, or the opening balance's account when the line is 0. */
  account: (line: number) => string;
  /** The entry being corrected, "JE-000232". */
  journalId?: string;
  /** The custodial account's name, for before_feed. */
  custodial?: string;
  /** in_feed_range: whether the account already had a feed when the form opened (its start moved) or not (it was linked meanwhile), and the custodial account's name. */
  hadFeed?: boolean;
  /** The institution, for "the first day Bank Y's imports cover". */
  institution?: string;
};

const who = (a: JournalAnswer) => (a.by?.kind === 'member' ? a.by.name : 'Another manager');

export function refusalOf(a: JournalAnswer, c: Context): JournalRefusal {
  const opening = c.mode === 'opening' || c.mode === 'opening-correct';
  const adjusting = c.mode === 'adjust' || c.mode === 'adjust-correct';
  const live = (text: string, more: Partial<JournalRefusal> = {}): JournalRefusal => ({ lead: 'Not posted.', text, closeOnly: false, reloads: false, ...more });
  const dead = (text: string, more: Partial<JournalRefusal> = {}): JournalRefusal => ({ lead: 'Not posted.', text, closeOnly: true, reloads: false, ...more });
  const { status, code } = a;

  if (status === 0) return { lead: 'No answer.', text: NO_ANSWER[c.mode], closeOnly: false, reloads: false, unknown: true };
  if (status === 429) return live('Too many requests in the last minute. Wait a minute, then try again.');
  if (status === 403) return dead(`You’re no longer a manager in ${c.entity}, so nothing was saved. An owner can tell you why.`, { reloads: true });
  if (status === 404) return dead(`${c.entity} isn’t available to you now, so nothing was saved. Close to reload the page.`, { reloads: true });
  if (status === 409 && code === 'already_corrected') {
    const id = c.journalId ?? 'this entry';
    // A bare body (nothing visible to name) takes the designer's text with no name and no time.
    if (!a.at) return dead(`${id} was corrected after this form opened, so it can’t be corrected again and nothing was saved. Close to see the latest entry.`, { reloads: true });
    return dead(`${who(a)} corrected ${id} at ${clockTime(a.at)}, so it can’t be corrected again and nothing was saved. Close to see the latest entry.`, { reloads: true });
  }
  if (adjusting && status === 409 && code === 'before_feed' && a.feedStart) {
    const day = longDate(a.feedStart);
    return live(`${c.custodial ?? c.account(1)}’s imports now start on ${day}, so an adjustment must be dated on or after that. Choose a later date.`, { feedStart: a.feedStart, asOfHelp: `Choose a date on or after ${day}.` });
  }
  if (adjusting && status === 422 && code === 'no_imports') {
    return dead(`${c.custodial ?? c.account(1)} has no imports yet, so it takes no adjustment and nothing was saved. Try again after its first import.`);
  }
  if (status === 409 && code === 'in_feed_range' && a.feedStart) {
    const day = longDate(a.feedStart);
    const acct = c.account(a.line ?? 1);
    const name = c.custodial ?? acct;
    const msg = c.hadFeed
      ? `${name}’s feed start moved to ${day} after this form opened, so an entry by hand on ${acct} must be dated before that, and nothing was saved. Choose an earlier date.`
      : `${name} was linked to a feed starting ${day} after this form opened, so an entry by hand on ${acct} must be dated before that, and nothing was saved. Choose an earlier date, or another account.`;
    return live(msg, { feedStart: a.feedStart, asOfHelp: `Choose a date before ${day}.` });
  }
  if (status === 409 && code === 'before_feed' && a.feedStart && c.feedStarts && !c.feedStarts.includes(a.feedStart)) {
    const day = longDate(a.feedStart);
    return live(`${c.custodial ?? c.account(0)} has an entry dated ${day}, so its opening balance must be dated before that, and nothing was saved. Choose an earlier date.`, { feedStart: a.feedStart, asOfHelp: `Choose a date before ${day}.`, plain: true });
  }
  if (status === 409 && code === 'before_feed' && a.feedStart) {
    const day = longDate(a.feedStart);
    return live(`An opening balance on ${c.custodial ?? c.account(0)} must be dated before ${day}, the first day ${c.institution ? `${c.institution}’s` : 'its'} imports cover, and nothing was saved. Choose an earlier date.`, {
      feedStart: a.feedStart,
      asOfHelp: `Choose a date before ${day}.`,
    });
  }
  if (status === 409 && code === 'opening_exists') {
    const id = a.journalNumber ? journalId(a.journalNumber) : 'another entry';
    return dead(`${c.account(0)} got an opening balance from another manager after this opened, ${id}, so nothing was saved. To change it, use Correct entry on that entry.`);
  }
  if (status === 422 && (code === 'inactive_account' || code === 'not_postable')) {
    const line = a.line ?? 1;
    const named = c.account(line);
    const inactive = code === 'inactive_account';
    const lead = inactive ? `${named} was made inactive after this form opened, so nothing was saved.` : `${named} can’t take entries by hand, so nothing was saved.`;
    const adjust = c.mode === 'adjust' || c.mode === 'adjust-correct';
    if (opening || (adjust && line === 1)) return dead(lead);
    return live(`${lead} Choose another account for ${adjust ? 'the other side' : `line ${line}`}.`, {
      line,
      lineHelp: inactive ? 'Inactive: it takes no new entries. Choose another account.' : 'Can’t take entries by hand. Choose another account.',
    });
  }
  if (status === 422 && code === 'future_date') return live('The date is after today. Choose today or an earlier date.');
  if ((status === 400 && code === 'invalid') || (status === 422 && code === 'unbalanced')) return live(opening || adjusting ? UNEXPECTED : INVALID);
  return live(UNEXPECTED);
}
