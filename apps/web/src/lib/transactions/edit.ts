// The review dialog's lines: what it opens with, what has changed, and what a request carries (ruling addendum 5).
import { cents, decimal, fieldText, typedCents } from './money';
import { opposite } from './list';
import type { ManagerLine, ReviewRow, Side } from './types';

export const MAX_LINES = 50;

/** A line as typed: one of `debit` and `credit` holds text, the other is empty. `side` is the field last typed in. */
export type EditLine = { key: number; account: string; memo: string; debit: string; credit: string };

let nextKey = 0;
export const editLine = (account: string | null, memo: string | null, side: Side, amount: string): EditLine => ({
  key: nextKey++,
  account: account ?? '',
  memo: memo ?? '',
  debit: side === 'debit' ? amount : '',
  credit: side === 'credit' ? amount : '',
});

export const emptyLine = (): EditLine => editLine('', '', 'debit', '');

/** The one line a rule gives, or an empty-account line for the whole amount, opposite the bank line. */
function wholeAmount(row: ReviewRow, account: string | null, memo: string | null): EditLine {
  const amount = cents(row.amount);
  return editLine(account, memo, opposite(row.amount), amount === 0n ? '' : fieldText(decimal(amount < 0n ? -amount : amount)));
}

/** A transaction's own lines. `rows.length > 1` is a group, whose rule and empty lines carry the payee as their memo. */
export function openingLines(rows: ReviewRow[]): EditLine[] {
  const group = rows.length > 1;
  return rows.flatMap((row) => {
    const p = row.proposal;
    if (p.kind === 'saved' && p.lines.length > 0) return p.lines.map((l) => editLine(l.accountId, l.memo, l.side, fieldText(l.amount)));
    return [wholeAmount(row, p.kind === 'rule' || p.kind === 'provider_category' ? p.accountId : null, group ? row.payee : null)];
  });
}

/** The rule's single line, put back. */
export const ruleLine = (row: ReviewRow, account: string): EditLine => wholeAmount(row, account, null);

export function openingMemo(rows: ReviewRow[], date: string): string {
  if (rows.length === 1) return rows[0]!.memo ?? rows[0]!.payee;
  const payees = new Set(rows.map((r) => r.payee));
  return payees.size === 1 ? rows[0]!.payee : `${rows.length} transactions, ${date}`;
}

export const sideOf = (l: EditLine): Side => (l.credit.trim() !== '' ? 'credit' : 'debit');
export const textOf = (l: EditLine) => (l.credit.trim() !== '' ? l.credit : l.debit);
/** Cents of the line, or null when its field is empty or not an amount. */
export const lineCents = (l: EditLine) => typedCents(textOf(l));
/** Something was typed that is not an amount above $0.00. */
export const badAmount = (l: EditLine) => textOf(l).trim() !== '' && lineCents(l) === null;

export function totals(rows: readonly { amount: string }[], lines: EditLine[]): { debit: bigint; credit: bigint } {
  let debit = 0n;
  let credit = 0n;
  for (const r of rows) {
    const a = cents(r.amount);
    if (a > 0n) debit += a;
    else credit -= a;
  }
  for (const l of lines) {
    const a = lineCents(l) ?? 0n;
    if (sideOf(l) === 'debit') debit += a;
    else credit += a;
  }
  return { debit, credit };
}

/** The lines as the routes take them. A line with no readable amount is sent as typed, and the server refuses it. */
export function managerLines(lines: EditLine[]): ManagerLine[] {
  return lines.map((l) => {
    const n = lineCents(l);
    return { accountId: l.account || null, side: sideOf(l), amount: n === null ? textOf(l).trim() : decimal(n), memo: l.memo.trim() === '' ? null : l.memo };
  });
}

export const fingerprint = (memo: string, lines: EditLine[]) => JSON.stringify([memo, managerLines(lines)]);
