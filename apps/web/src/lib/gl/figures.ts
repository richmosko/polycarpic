// The General Ledger's sign and label rules (DESIGN § General Ledger: tree & register; § Contra accounts, `#tree`). Pure: the chart, the register
// and the map read every figure through here. Roll-ups go by parent id, never by number (an account may be moved or renumbered).
import { formatMoney } from '../format/money';
import { longDate, shortDate } from '../transactions/format';
import { cents } from '../transactions/money';

type Side = 'debit' | 'credit';
export interface FigureRow {
  id: string;
  parentId: string | null;
  class: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  normalSide: Side;
  contra: boolean;
  total: string;
}

const plain = (n: bigint) => `${n < 0n ? '-' : ''}${(n < 0n ? -n : n) / 100n}.${String((n < 0n ? -n : n) % 100n).padStart(2, '0')}`;

/** What a figure cell shows: the text, whether it is a "Less:" deduction, and whether it is zero (muted ink). */
export interface Figure {
  text: string;
  less: boolean;
  zero: boolean;
}

/**
 * A row's figure under its parent. A contra account whose side differs from its parent's is a deduction: "Less:" and the amount in parentheses,
 * so the column adds (Sailboat $45,000.00, Less ($6,000.00)). A deduction against its own side adds back and reads with no parentheses.
 * Any other row reads on its own normal side; a figure against that side carries a minus. `extra` is added on the row's own side (the
 * computed equity lines on the Equity root).
 */
export function chartFigure(row: FigureRow, parent: FigureRow | null, extra = 0n): Figure {
  const own = cents(row.total) + extra;
  if (row.contra && parent && parent.normalSide !== row.normalSide) {
    if (own === 0n) return { text: formatMoney('0.00'), less: true, zero: true };
    return { text: own > 0n ? `(${formatMoney(plain(own))})` : formatMoney(plain(-own)), less: true, zero: false };
  }
  return { text: formatMoney(plain(own)), less: false, zero: own === 0n };
}

/** The Equity root also adds Retained earnings and Net income (credit-positive), so Assets equal Liabilities plus Equity on the chart. */
export function equityExtra(row: FigureRow, equity: { retainedEarnings: string; netIncome: string }): bigint {
  if (row.parentId !== null || row.class !== 'equity') return 0n;
  const sum = cents(equity.retainedEarnings) + cents(equity.netIncome);
  return row.normalSide === 'credit' ? sum : -sum;
}

/** The last row (in the order given) under the Equity root, or the root itself: the two computed lines follow it. Null when there is no Equity root. */
export function equityTail<T extends { id: string; parentId: string | null; class: string }>(rows: readonly T[]): string | null {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const rootOf = (r: T): T => {
    let at = r;
    for (let i = 0; at.parentId !== null && i < 64; i++) {
      const up = byId.get(at.parentId);
      if (!up) break;
      at = up;
    }
    return at;
  };
  const root = rows.find((r) => r.parentId === null && r.class === 'equity');
  if (!root) return null;
  let last: string | null = null;
  for (const r of rows) if (rootOf(r).id === root.id) last = r.id;
  return last;
}

/** A computed line's figure: credit-positive, a loss with a minus. */
export const computedFigure = (amount: string): Figure => {
  const n = cents(amount);
  return { text: formatMoney(plain(n)), less: false, zero: n === 0n };
};

/** The two computed lines' sub-labels: every year before asOf's, and the year to date. */
export function computedLabels(asOf: string, period: { from: string; to: string }): { retained: string; net: string } {
  return { retained: `Income less expenses, every year before ${asOf.slice(0, 4)}`, net: `Income less expenses, ${rangeText(period)}` };
}

/** "Jan 1 – Sep 12, 2026"; across two years each end carries its year. */
export function rangeText(r: { from: string; to: string }): string {
  return r.from.slice(0, 4) === r.to.slice(0, 4) ? `${shortDate(r.from)} – ${longDate(r.to)}` : `${longDate(r.from)} – ${longDate(r.to)}`;
}

/** True when no account and no computed line holds anything: the chart draws "Nothing posted yet." */
export const nothingPosted = (rows: readonly { total: string }[], equity: { retainedEarnings: string; netIncome: string }): boolean =>
  rows.every((r) => cents(r.total) === 0n) && cents(equity.retainedEarnings) === 0n && cents(equity.netIncome) === 0n;

/** A figure on its own side with the side marker, for a contra account's register: "$6,000.00 Cr". */
export function sideFigure(amount: string, side: Side): string {
  const n = cents(amount);
  return `${formatMoney(plain(n))} ${side === 'debit' ? 'Dr' : 'Cr'}`;
}

/** An unsigned amount, "—" when it is zero (a register's Debit and Credit columns). */
export function columnAmount(amount: string): string {
  const n = cents(amount);
  return n === 0n ? '—' : formatMoney(plain(n < 0n ? -n : n));
}
