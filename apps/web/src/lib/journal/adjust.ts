// What Adjust balance decides from what is typed (DESIGN § Entries on linked accounts; ruling R3, R4, R5). Pure, so every rule is testable alone.
import { shortDate } from '../transactions/format';
import { cents, signed, typedCents } from '../transactions/money';
import type { Side } from '../transactions/types';
import { dateOk, effectSentence, textProblem } from './model';
import type { Direction } from './requests';
import type { DuplicateCandidate, LinkedTarget, ManualRow } from './types';

const flip = (s: Side): Side => (s === 'debit' ? 'credit' : 'debit');

/**
 * The sides of the two lines: Increase puts the linked account on its normal side, Decrease on the other (R4); line 2 takes the opposite.
 * A card's "Decrease what you owe" is a debit of its liability, which is the same rule.
 */
export function adjustSides(normalSide: Side, direction: Direction): { linked: Side; other: Side } {
  const linked = direction === 'increase' ? normalSide : flip(normalSide);
  return { linked, other: flip(linked) };
}

/** The two option cards, in the words of the account's kind (a card follows what is owed). */
export function directionCards(t: Pick<LinkedTarget, 'accountType' | 'account'>): { value: Direction; title: string; text: string }[] {
  const owed = t.accountType === 'credit_card';
  const n = t.account.name;
  return owed
    ? [
        { value: 'decrease', title: 'Decrease what you owe', text: `The books show more owed on ${n} than the card issuer reports.` },
        { value: 'increase', title: 'Increase what you owe', text: `The books show less owed on ${n} than the card issuer reports.` },
      ]
    : [
        { value: 'decrease', title: 'Decrease the balance', text: `The books hold more in ${n} than the bank reports.` },
        { value: 'increase', title: 'Increase the balance', text: `The books hold less in ${n} than the bank reports.` },
      ];
}

export const REASON_PROBLEM = { empty: 'Enter a reason.', long: 'Use 500 characters or fewer.', hidden: 'Remove the hidden formatting characters.' } as const;

/** The reason's problem in the drawn words, or null. An empty reason is reported only once the person has tried to post. */
export const reasonProblem = (reason: string) => {
  const p = textProblem(reason, true);
  return p === null ? null : REASON_PROBLEM[p];
};

export type AdjustReadiness = { ready: boolean; hint: string };

/** Whether the adjustment can post, and the one hint that says what is missing (first match wins, as DESIGN lists them). */
export function adjustReadiness(f: { direction: Direction | null; amount: string; date: string; reason: string }, today: string, feedStart: string | null = null): AdjustReadiness {
  const fail = (hint: string): AdjustReadiness => ({ ready: false, hint });
  if (f.direction === null) return fail('Choose decrease or increase to post.');
  if (f.amount.trim() !== '' && typedCents(f.amount) === null) return fail('Fix the amount to post.');
  if (f.amount.trim() === '') return fail('Enter an amount to post.');
  const r = textProblem(f.reason, true);
  if (r === 'empty') return fail('Enter a reason to post.');
  if (r === 'long') return fail('Shorten the reason to post.');
  if (r === 'hidden') return fail(REASON_PROBLEM.hidden);
  if (!dateOk(f.date, today)) return fail(f.date === '' ? 'Choose a date to post.' : 'Choose today or an earlier date to post.');
  if (feedStart !== null && f.date < feedStart) return fail('Fix the date to post.');
  return { ready: true, hint: '' };
}

/** The caution over Adjust balance when drafts on the account are staged: the first named, the rest counted (DESIGN #adjust-pending). */
export function stagedCaution(count: number, custodialName: string, first: { date: string; payee: string; amount: string }): { lead: string; body: string; link: string } {
  const one = count === 1;
  return {
    lead: `${count} staged ${one ? 'draft' : 'drafts'} on ${custodialName} ${one ? 'isn’t' : 'aren’t'} posted yet:`,
    body: `${shortDate(first.date)} · ${first.payee} ${signed(cents(first.amount))}${one ? '' : ` and ${count - 1} more`}, in For review. If ${one ? 'it explains' : 'one of them explains'} the difference, post it instead.`,
    link: one ? 'Open it in For review' : 'Open them in For review',
  };
}

/** What the linked line does, live under Amount: "What you own in Bank Y checking goes down by $37.18." Null until direction and amount are valid. */
export function adjustEffect(t: LinkedTarget, direction: Direction | null, cents: bigint | null): string | null {
  if (direction === null || cents === null) return null;
  return effectSentence(t.account.class, adjustSides(t.account.normalSide, direction).linked, t.account.name, cents, { normalSide: t.account.normalSide, contra: false });
}

/** The linked line signed like a bank row: a debit is plus, a credit minus (a charge on a card is a credit, a payment a debit). */
export const adjustSigned = (t: Pick<LinkedTarget, 'account'>, direction: Direction, cents: bigint): bigint =>
  adjustSides(t.account.normalSide, direction).linked === 'debit' ? cents : -cents;

/** The toast's amount, "−$37.18". */
export const adjustToastAmount = (t: Pick<LinkedTarget, 'account'>, direction: Direction, cents: bigint): string => signed(adjustSigned(t, direction, cents));

/** A candidate's amount as a bank row shows it, "+$1,500.00": the route sends it signed as the linked line is (debit plus, credit minus). */
export const candidateAmount = (c: DuplicateCandidate): string => signed(cents(c.amount));

/**
 * What Correct entry opens an adjustment with: its own fields, read back from the row. The linked leg is the debit when its signed amount is positive;
 * Increase is the linked leg on the account's stored normal side.
 */
export function adjustmentFields(row: ManualRow, normalSide: Side): { direction: Direction; offsetAccountId: string | null; linkedAccountId: string | null } | null {
  if (row.signedAmount === null) return null;
  const linkedSide: Side = cents(row.signedAmount) >= 0n ? 'debit' : 'credit';
  const linked = row.lines.find((l) => l.side === linkedSide);
  const other = row.lines.find((l) => l.side !== linkedSide);
  if (!linked || !other) return null;
  return { direction: linkedSide === normalSide ? 'increase' : 'decrease', offsetAccountId: other.accountId, linkedAccountId: linked.accountId };
}

/**
 * The linked account of a posted adjustment, as Correct entry needs it: read back from the row's own legs. The institution and the number are not on the row, so the
 * subtitle names the custodial account alone, and a credit-normal leg reads as a card.
 */
export function targetOfAdjustment(row: ManualRow): LinkedTarget | null {
  if (row.custodial === null || row.signedAmount === null) return null;
  const linkedSide: Side = cents(row.signedAmount) >= 0n ? 'debit' : 'credit';
  const leg = row.lines.find((l) => l.side === linkedSide);
  if (!leg) return null;
  return {
    custodialId: row.custodial.id,
    custodialName: row.custodial.name,
    institution: row.custodial.institution,
    last4: row.custodial.last4,
    accountType: row.custodial.accountType,
    account: { id: leg.accountId, number: leg.number, name: leg.path.split(' › ').at(-1) ?? leg.path, path: leg.path, class: leg.normalSide === 'debit' ? 'asset' : 'liability', normalSide: leg.normalSide },
    // The row carries no feed dates: the date field is open, and the server's before_feed answer moves the floor.
    feedStart: null,
    adjustFrom: null,
    adjustTo: null,
    staged: null,
  };
}
