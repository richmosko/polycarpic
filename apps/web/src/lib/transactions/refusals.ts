// A refused request in the drawn words (DESIGN § A server refusal and its table). An error body is a code (and, on a 422 gate
// failure, the gate); nothing the service sends is ever shown.
import { clockTime, longDate } from './format';
import { journalId, type Answer } from './requests';
import { unsupportedKind } from './list';
import type { PostedRow, ReviewRow } from './types';

export type Action = 'save' | 'post' | 'remove';

export type Refusal = {
  lead: 'Not saved.' | 'Not posted.' | 'Not removed.';
  text: string;
  /** The dialog is out of date: only Close is offered, and closing reloads the list. */
  closeOnly: boolean;
  /** The line whose account control is marked invalid. */
  line?: number;
  /** The check that turns to failing, with the line under it. */
  gate?: 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6';
  gateFix?: string;
  /** Shown in the remove-rule confirm block instead of the note at the top. */
  inRemove?: boolean;
  /** A row's Post toast carries no Review action: the row cannot be reviewed into posting (before_opening). */
  noAction?: boolean;
};

export type Context = {
  entity: string;
  action: Action;
  group: boolean;
  /** After a 409: the posted row the reload returned. */
  posted?: PostedRow | null;
  /** After a 409 in a group: the payee of the transaction that changed. */
  changedPayee?: string | null;
  /** After a 422 invalid_account: the first of the manager's lines whose account is no longer offered. */
  badLine?: number;
  ruleName?: string;
  payee?: string;
  /** After a 422 on G5: the reloaded row that now has no bank line to post to. */
  blockedRow?: ReviewRow | null;
  /** The custodial account's name, for before_opening. */
  account?: string;
  /** A row's own Post or quick save: the answer shows in a toast, whose action is Review, never Close. */
  inline?: boolean;
};

const NO_ANSWER = 'The server didn’t answer, so nothing was saved. Try again.';
const UNEXPECTED = 'Something went wrong on our side, so nothing was saved. Try again, and reload the page if it happens again.';

const LEAD = { save: 'Not saved.', post: 'Not posted.', remove: 'Not removed.' } as const;

const poster = (p: PostedRow) => (p.postedBy.kind === 'member' ? p.postedBy.name : 'Another manager');

export const notManager = (entity: string) => `You can view ${entity} but not post in it. An owner can change your role.`;

export function refusalOf(answer: Answer, c: Context): Refusal {
  const lead = LEAD[c.action];
  const live = (text: string, more: Partial<Refusal> = {}): Refusal => ({ lead, text, closeOnly: false, ...more });
  const dead = (text: string, more: Partial<Refusal> = {}): Refusal => ({ lead, text, closeOnly: true, ...more });
  const { status, code } = answer;

  if (c.action === 'remove' && (status === 404 || status === 409)) {
    return dead(`The rule for “${c.ruleName}” changed or was removed since you opened this. Close and open the transaction again.`, { inRemove: true });
  }
  if (status === 429) return live('Too many requests in the last minute. Wait a minute, then try again.');
  if (status === 409 && code === 'rule_exists') {
    return dead(`Another manager just made a rule for “${c.payee}”. Close and open the transaction again; the rule fills it in.`);
  }
  if (status === 409 && code === 'before_opening') {
    return dead(`${c.account ?? 'This account'} has an opening balance dated on or after this transaction, which already counts it, so nothing was saved. To post it, use Correct entry on the opening balance with an earlier date.`, { noAction: true });
  }
  // POLY-220 G3: the feed start moved (or the feed ended) after this page loaded, so the row now falls on a day kept by hand (DESIGN #fr-refused-review, #fr-refused-row).
  if (status === 409 && code === 'in_hand_range') {
    const account = c.account ?? 'This account';
    const why = answer.feedEnd ? `${account}’s feed ended on ${longDate(answer.feedEnd)}` : answer.feedStart ? `${account}’s feed start moved to ${longDate(answer.feedStart)}` : `${account}’s feed changed`;
    if (c.group) return dead(`${why} after this page loaded, so a transaction here falls on a day kept by hand and nothing was posted. Close to reload the list; it stays there with why it can’t post.`);
    return dead(`${why} after this page loaded, so this transaction falls on a day kept by hand and nothing was saved. Close to reload the list; it stays there with why it can’t post.`, { noAction: true });
  }
  if (c.group && (status === 409 || status === 404)) {
    const which = c.changedPayee ? `${c.changedPayee} changed since you opened this group` : 'A transaction in this group changed since you opened it';
    return dead(`${which}, so nothing was posted. Close and select the transactions again.`);
  }
  if (status === 409 && code === 'already_posted') {
    const p = c.posted;
    const who = p ? poster(p) : 'Another manager';
    const at = p ? ` at ${clockTime(p.postedAt)} as ${journalId(p.journalNumber)}` : '';
    const gateFix = `${who} posted it${at}.`;
    if (c.action === 'save') return dead(`${who} posted this transaction${at}.`, { gate: 'G4', gateFix });
    return dead(`${who} posted this transaction${at}, so it is no longer waiting for review. Nothing from this dialog was saved.`, { gate: 'G4', gateFix });
  }
  if ((status === 409 || status === 404) && c.inline) {
    // DESIGN import-review.html#row-post-changed: the toast's action is Review, so the text never says Close.
    const who = c.payee ?? 'This transaction';
    return dead(`${who} changed since you loaded the page, so nothing was ${c.action === 'save' ? 'saved' : 'posted'}. Review it again.`);
  }
  if (status === 409 || status === 404) {
    return dead('This transaction was changed since you opened it, so your changes weren’t kept. Close and open it again to see the latest.');
  }
  if (status === 403) return dead(notManager(c.entity), { gate: 'G6', gateFix: notManager(c.entity) });
  if (status === 422 && code === 'invalid_account') {
    const line = c.badLine ?? 2;
    return live(`That account isn’t available in ${c.entity}. Choose another account for line ${line}.`, { line });
  }
  if (status === 422 && code === 'rule_limit_reached') {
    return live(`${c.entity} has 200 rules, the most it can hold. Untick “Always use …” to save without a rule, or remove a rule from another transaction first.`);
  }
  if (status === 422 && code === 'rule_not_possible') {
    return live('The bank gave this transaction no payee name to match, so it can’t have a rule. Untick “Always use …” to save or post without one.');
  }
  if (status === 422 && code === 'gate_failed') return gateRefusal(answer.gate, c);
  return live(status === 0 ? NO_ANSWER : UNEXPECTED);
}

function gateRefusal(gate: string | undefined, c: Context): Refusal {
  const lead = LEAD[c.action];
  const as = (g: NonNullable<Refusal['gate']>, text: string, closeOnly: boolean): Refusal => ({ lead, text, closeOnly, gate: g, gateFix: text });
  switch (gate) {
    case 'G1':
      return as('G1', 'Debits and credits don’t match. Change an amount or add a line.', false);
    case 'G2':
      return as('G2', `That account isn’t in ${c.entity}’s books. Choose another account.`, false);
    case 'G3':
      return as('G3', 'These transactions are from more than one bank date. Group transactions from one date at a time.', true);
    case 'G4':
      return as('G4', 'It was posted already.', true);
    case 'G5': {
      const row = c.blockedRow;
      if (row?.blocked === 'unmapped_account') {
        const unlinked = `${row.source.accountName} isn’t linked to an account in ${c.entity}’s books yet`;
        return {
          ...as('G5', `${unlinked}, so nothing was posted. Link it on Custodial Accounts, then try again.`, true),
          gateFix: `${unlinked}. Link it on Custodial Accounts, then post.`,
        };
      }
      const kind = row?.blocked === 'unsupported_account' ? unsupportedKind(row) : null;
      if (kind) {
        const cannot = `Transactions from ${kind} can’t be posted here`;
        return { ...as('G5', `${cannot}, so nothing was posted.`, true), gateFix: `${cannot}.` };
      }
      return as('G5', 'The bank line no longer matches the bank’s amount. Close and open the transaction again.', true);
    }
    case 'G6':
      return as('G6', notManager(c.entity), true);
    default:
      return { lead, text: UNEXPECTED, closeOnly: false };
  }
}
