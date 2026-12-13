// What Adjust balance decides from what is typed (DESIGN § Entries on linked accounts; ruling R3, R4, R5). Pure, so every rule is testable alone.
import { cents, signed, typedCents } from '../transactions/money';
import type { Side } from '../transactions/types';
import { dateOk, effectSentence, textProblem } from './model';
import type { Direction } from './requests';
import type { DuplicateCandidate, LinkedTarget } from './types';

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
export function adjustReadiness(f: { direction: Direction | null; amount: string; date: string; reason: string }, today: string): AdjustReadiness {
  const fail = (hint: string): AdjustReadiness => ({ ready: false, hint });
  if (f.direction === null) return fail('Choose decrease or increase to post.');
  if (f.amount.trim() !== '' && typedCents(f.amount) === null) return fail('Fix the amount to post.');
  if (f.amount.trim() === '') return fail('Enter an amount to post.');
  const r = textProblem(f.reason, true);
  if (r === 'empty') return fail('Enter a reason to post.');
  if (r === 'long') return fail('Shorten the reason to post.');
  if (r === 'hidden') return fail(REASON_PROBLEM.hidden);
  if (!dateOk(f.date, today)) return fail(f.date === '' ? 'Choose a date to post.' : 'Choose today or an earlier date to post.');
  return { ready: true, hint: '' };
}

/** What the linked line does, live under Amount: "What you own in Bank Y checking goes down by $37.18." Null until direction and amount are valid. */
export function adjustEffect(t: LinkedTarget, direction: Direction | null, cents: bigint | null): string | null {
  if (direction === null || cents === null) return null;
  return effectSentence(t.account.class, adjustSides(t.account.normalSide, direction).linked, t.account.name, cents);
}

/** The linked line signed like a bank row: a debit is plus, a credit minus (a charge on a card is a credit, a payment a debit). */
export const adjustSigned = (t: Pick<LinkedTarget, 'account'>, direction: Direction, cents: bigint): bigint =>
  adjustSides(t.account.normalSide, direction).linked === 'debit' ? cents : -cents;

/** The toast's amount, "−$37.18". */
export const adjustToastAmount = (t: Pick<LinkedTarget, 'account'>, direction: Direction, cents: bigint): string => signed(adjustSigned(t, direction, cents));

/** A candidate's amount as a bank row shows it, "+$1,500.00": its own sign when the route sends one, else the adjustment's. */
export const candidateAmount = (c: DuplicateCandidate, t: Pick<LinkedTarget, 'account'>, direction: Direction): string => {
  const n = cents(c.amount);
  return signed(/^[+-]/.test(c.amount) ? n : adjustSigned(t, direction, n));
};
