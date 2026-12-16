// What the hand-entry dialogs decide from what is typed (DESIGN § Journal entries by hand; ruling A8, A9). Pure, so every rule is testable alone.
import { hasControls } from '@poly/posting/checks';
import { badAmount, editLine, lineCents, sideOf, textOf, type EditLine } from '../transactions/edit';
import { decimal, fieldText, money } from '../transactions/money';
import type { Side } from '../transactions/types';
import type { EntryAccount, EntryClass, ManualLeg } from './types';

export const MAX_LINES = 50;
export const MAX_TEXT = 500;

/** Code points of the NFC form, as the server counts them (SC9). */
export const textLength = (t: string) => [...t.normalize('NFC')].length;

export type TextProblem = 'empty' | 'long' | 'hidden';
export const TEXT_PROBLEM: Record<TextProblem, string> = {
  empty: 'Enter a description.',
  long: 'Use 500 characters or fewer.',
  hidden: 'Remove the hidden formatting characters.',
};

/** The description is required; the line memo is optional. Neither is ever trimmed or cut. */
export function textProblem(t: string, required: boolean): TextProblem | null {
  if (required && t.trim() === '') return 'empty';
  if (hasControls(t)) return 'hidden';
  return textLength(t) > MAX_TEXT ? 'long' : null;
}

/** The person's local calendar date, "2026-09-14". */
export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The calendar day before a date, "2025-03-02" for "2025-03-03". */
export function dayBefore(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! - 1)).toISOString().slice(0, 10);
}

/** A calendar date no later than today. */
export function dateOk(date: string, today: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) && date <= today;
}

const OFFSETS: Record<EntryClass, string> = { asset: 'Assets', liability: 'Liabilities', equity: 'Equity', income: 'Income', expense: 'Expenses' };

/** The account's stored facts a sentence reads (POLY-215 addendum 1 §3): required, so nothing falls back to the class's side. */
export type SentenceAccount = { normalSide: Side; contra: boolean };

/** What a line does to its account, in plain words, under it (DESIGN's tables). A contra account's sentence reads its stored side: a line on that side raises it. */
export function effectSentence(cls: EntryClass, side: Side, name: string, amount: bigint, acct: SentenceAccount): string {
  const a = money(amount);
  if (acct.contra) return `${name}, which offsets ${OFFSETS[cls]}, goes ${side === acct.normalSide ? 'up' : 'down'} by ${a}.`;
  const debit = side === 'debit';
  switch (cls) {
    case 'asset':
      return `What you own in ${name} goes ${debit ? 'up' : 'down'} by ${a}.`;
    case 'liability':
      return `What you owe on ${name} goes ${debit ? 'down' : 'up'} by ${a}.`;
    case 'equity':
      return `${name}, part of the owners’ stake, goes ${debit ? 'down' : 'up'} by ${a}.`;
    case 'income':
      return `Income in ${name} goes ${debit ? 'down' : 'up'} by ${a}.`;
    case 'expense':
      return `Spending in ${name} goes ${debit ? 'up' : 'down'} by ${a}.`;
  }
}

/** The line as the person sees it before posting: a blank line is neither started nor wrong. */
export const started = (l: EditLine) => l.account !== '' || textOf(l).trim() !== '' || l.memo !== '';
export const lineDone = (l: EditLine) => l.account !== '' && lineCents(l) !== null;

export function totals(lines: EditLine[]): { debit: bigint; credit: bigint } {
  let debit = 0n;
  let credit = 0n;
  for (const l of lines) {
    const a = lineCents(l) ?? 0n;
    if (sideOf(l) === 'debit') debit += a;
    else credit += a;
  }
  return { debit, credit };
}

const lineList = (ns: number[]) => (ns.length === 1 ? `line ${ns[0]}` : `lines ${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`);

export type Readiness = { ready: boolean; hint: string; debit: bigint; credit: bigint; nothing: boolean };

/** Whether the entry can post, and the one hint that says what is missing (first match wins, as DESIGN lists them). */
export function readiness(form: { date: string; description: string; lines: EditLine[] }, today: string, allowed?: ReadonlySet<string>): Readiness {
  const { debit, credit } = totals(form.lines);
  const nothing = !form.lines.some(started);
  const at = (pick: (l: EditLine) => boolean) => form.lines.flatMap((l, i) => (pick(l) ? [i + 1] : []));
  const noAccount = at((l) => l.account === '');
  // An account kept on a line that no longer takes entries (a correction's original line, an account made inactive since).
  const gone = at((l) => l.account !== '' && !!allowed && !allowed.has(l.account));
  const noAmount = at((l) => l.account !== '' && textOf(l).trim() === '');
  const badAmounts = at((l) => badAmount(l));
  const badMemo = at((l) => textProblem(l.memo, false) !== null);
  const fail = (hint: string): Readiness => ({ ready: false, hint, debit, credit, nothing });
  if (!dateOk(form.date, today)) return fail(form.date === '' ? 'Choose a date to post.' : 'Choose today or an earlier date to post.');
  const d = textProblem(form.description, true);
  if (d) return fail(d === 'empty' ? 'Enter a description to post.' : d === 'long' ? 'Shorten the description to post.' : TEXT_PROBLEM[d]);
  if (form.lines.length < 2 || form.lines.length > MAX_LINES) return fail('An entry needs 2 to 50 lines to post.');
  if (gone.length) return fail(`Choose another account for ${lineList(gone)} to post.`);
  if (noAccount.length) return fail(`Choose an account for ${lineList(noAccount)} to post.`);
  if (noAmount.length) return fail(`Enter an amount for ${lineList(noAmount)} to post.`);
  if (badAmounts.length) return fail(`Fix the amount on ${lineList(badAmounts)} to post.`);
  if (badMemo.length) return fail(`Fix the memo on ${lineList(badMemo)} to post.`);
  if (debit !== credit) return fail('Debits and credits must match to post.');
  return { ready: true, hint: '', debit, credit, nothing };
}

/** "Balanced · $450.00", "Off by $10.00", or the quiet "Debits $0.00 · Credits $0.00". */
export function balanceText(r: Pick<Readiness, 'debit' | 'credit' | 'nothing'>): { tone: 'balanced' | 'off' | 'quiet'; text: string } {
  if (r.nothing && r.debit === 0n && r.credit === 0n) return { tone: 'quiet', text: `Debits ${money(0n)} · Credits ${money(0n)}` };
  const diff = r.debit - r.credit;
  return diff === 0n ? { tone: 'balanced', text: `Balanced · ${money(r.debit)}` } : { tone: 'off', text: `Off by ${money(diff)}` };
}

/** The line Add line starts with: the difference on the side that balances the entry, and no account. */
export function balancingAmount(lines: EditLine[]): { side: Side; amount: string } | null {
  const { debit, credit } = totals(lines);
  if (debit === credit) return null;
  return debit > credit ? { side: 'credit', amount: decimal(debit - credit) } : { side: 'debit', amount: decimal(credit - debit) };
}

/** The lines as the routes take them. */
export function sentLines(lines: EditLine[]): { accountId: string; side: Side; amount: string; memo: string | null }[] {
  return lines.map((l) => {
    const n = lineCents(l);
    return { accountId: l.account, side: sideOf(l), amount: n === null ? textOf(l).trim() : decimal(n), memo: l.memo.trim() === '' ? null : l.memo };
  });
}

/** What the correction dialog opens with: the entry’s own lines. */
export const linesOf = (legs: ManualLeg[]): EditLine[] => legs.map((l) => editLine(l.accountId, l.memo, l.side, fieldText(l.amount)));

/** The picker's accounts: those that take a hand entry. */
export const offered = (accounts: readonly EntryAccount[]) => accounts.filter((a) => a.takes === 'yes');



/** What follows "Normal balance Dr" under a line: nothing until the line has an amount, then " · " and what it does. */
export const normalTail = (sentence: string | null): string => (sentence === null ? '' : ` · ${sentence}`);

/** The opening dialog's tail after "Normal balance Dr": nothing until the amount is valid. */
export const openingSentence = (cls: 'asset' | 'liability', name: string, shown: string | null, acct: SentenceAccount): string | null =>
  shown === null ? null : acct.contra ? `${name}, which offsets ${OFFSETS[cls]}, starts at ${shown}.` : `${cls === 'asset' ? 'What you own in' : 'What you owe on'} ${name} starts at ${shown}.`;
export const openingTail = (cls: 'asset' | 'liability', name: string, shown: string | null, acct: SentenceAccount): string => normalTail(openingSentence(cls, name, shown, acct));

/** A line sentence split around its amount, so the amount can be drawn in bold mono: "What you own in X goes down by |$37.18|." Null when it holds no amount. */
export function splitAmount(sentence: string | null): [string, string, string] | null {
  const m = sentence === null ? null : /^(.*)(\$[\d,]+\.\d{2})(.*)$/s.exec(sentence);
  return m ? [m[1]!, m[2]!, m[3]!] : null;
}
