// The account register's and the opened entry's words (DESIGN § General Ledger: tree & register). Pure, so each rule has its own test.
import type { AccountRegister, LedgerEntry, LedgerEntryStatus, LedgerPostedBy, LedgerTrailEntry, RegisterRow } from '@poly/ledger/chart';
import { formatMoney } from '../format/money';
import { longDate, shortDate } from '../transactions/format';
import { cents } from '../transactions/money';
import { journalId } from '../transactions/requests';
import { rangeText, sideFigure } from './figures';

type Cls = AccountRegister['account']['class'];
/** Income and expense accounts read the year to date and restart at zero each 1 January. */
export const isPeriodClass = (c: Cls): boolean => c === 'income' || c === 'expense';

const plain = (n: bigint) => `${n < 0n ? '-' : ''}${(n < 0n ? -n : n) / 100n}.${String((n < 0n ? -n : n) % 100n).padStart(2, '0')}`;

/** A balance as the register shows it: a contra account on its own side with the side marker, any other with a minus when against its side. */
export const registerFigure = (amount: string, a: { contra: boolean; normalSide: 'debit' | 'credit' }): string =>
  a.contra ? sideFigure(amount, a.normalSide) : formatMoney(plain(cents(amount)));

/** The names above the account in its path ("Assets › Cash and cash equivalents"); the path carries the account's own name last. */
export function parentsOf(a: { path: string; name: string }): string {
  const tail = ` › ${a.name}`;
  return a.path.endsWith(tail) ? a.path.slice(0, -tail.length) : a.path === a.name ? '' : a.path;
}

export interface RegisterHead {
  eyebrow: string;
  figure: string;
  /** The figure split for a contra account, so the side marker can be drawn small: "$6,000.00" and "Cr". */
  side: 'Dr' | 'Cr' | null;
  sub: string;
  count: string;
}

/** The register's header and count line. */
export function headOf(r: AccountRegister): RegisterHead {
  const a = r.account;
  const period = isPeriodClass(a.class);
  const up = parentsOf(a);
  const when = period ? `year to date, ${rangeText({ from: `${r.asOf.slice(0, 4)}-01-01`, to: r.asOf })}` : `as of ${longDate(r.asOf)}`;
  let sub = [a.number, up, when].filter(Boolean).join(' · ');
  const figure = formatMoney(plain(cents(r.balance)));
  if (a.contra && up) sub += `. On the Chart of accounts it reads “Less: … (${figure})”: it comes off ${up.split(' › ').at(-1)}.`;
  const n = r.total;
  const count = n === 1 ? '1 entry' : `${n.toLocaleString('en-US')} entries${n > 1 ? ', newest first' : ''}${n > 1 && period ? '; the balance restarts each Jan 1' : ''}`;
  return { eyebrow: period ? 'Year to date' : 'Balance', figure, side: a.contra ? (a.normalSide === 'debit' ? 'Dr' : 'Cr') : null, sub, count };
}

/** The year line drawn above the newest row of an older year: "2025 ended at $26,740.00, now part of Retained earnings. 2026 starts again at $0.00 on Jan 1." */
export function yearLine(row: RegisterRow, a: { contra: boolean; normalSide: 'debit' | 'credit' }): { year: string; amount: string; next: string } | null {
  if (!row.lastOfYear) return null;
  const year = row.postingDate.slice(0, 4);
  return { year, amount: registerFigure(row.balance, a), next: String(Number(year) + 1) };
}

/** A reversed row's or a reversal's second line: "reversed by JE-000043, Jan 5, 2026" / "reversal of JE-000038, Dec 18, 2025". */
export function registerLinkLine(row: Pick<RegisterRow, 'status' | 'link'>): string | null {
  if (!row.link) return null;
  const to = `${journalId(row.link.journalNumber)}, ${longDate(row.link.postingDate)}`;
  return row.status === 'reversal' ? `reversal of ${to}` : row.status === 'reversed' ? `reversed by ${to}` : null;
}

/** A date as a row shows it: the year only when it is not the as-of year. */
export const rowDate = (date: string, asOf: string): string => (date.slice(0, 4) === asOf.slice(0, 4) ? shortDate(date) : longDate(date));

/** The status badge: its words and its style; Posted is outline, Corrected has the dot, Reversed is italic and muted, Reversal is outline. */
export function statusOf(s: LedgerEntryStatus): { label: string; kind: 'posted' | 'corrected' | 'reversed' | 'reversal' } {
  return { label: s === 'posted' ? 'Posted' : s === 'corrected' ? 'Corrected' : s === 'reversed' ? 'Reversed' : 'Reversal', kind: s };
}
/** A row reads muted when it is out of the books' live figures: a reversed original and its reversal. */
export const isMutedStatus = (s: LedgerEntryStatus): boolean => s === 'reversed' || s === 'reversal';

/** Who posted, as the caller may see it (D54): a viewer reads "Manager". */
export const postedByText = (by: LedgerPostedBy): string => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'A former member' : 'Manager');

/** One block of an opened entry: its label and its legs, struck when it is a reversed original. */
export interface EntryBlock {
  key: string;
  label: string;
  lines: LedgerEntry['lines'];
  struck: boolean;
}

/**
 * The blocks of an opened entry, oldest first: each original ("Original entry JE-… (date) — reversed · who"), then its reversal, then the
 * entry itself, "Corrected entry" when it has a trail and "Entry" when it has none. A reversal's own block reads "Reversal".
 */
export function blocksOf(e: LedgerEntry, asOf: string, withWho = true): EntryBlock[] {
  const d = (date: string) => rowDate(date, asOf);
  const by = (p: LedgerPostedBy) => (withWho ? ` · ${postedByText(p)}` : '');
  const trail = [...e.trail].sort((x, y) => y.depth - x.depth || (x.role === 'original' ? 0 : 1) - (y.role === 'original' ? 0 : 1));
  const label = (t: LedgerTrailEntry) =>
    t.role === 'original' ? `Original entry ${journalId(t.journalNumber)} (${d(t.postingDate)}) — reversed${by(t.postedBy)}` : `Reversal ${journalId(t.journalNumber)} (${d(t.postingDate)})${by(t.postedBy)}`;
  const blocks: EntryBlock[] = trail.map((t) => ({ key: `${t.role}-${t.journalNumber}`, label: label(t), lines: t.lines, struck: t.role === 'original' }));
  const noun = e.status === 'reversal' ? 'Reversal' : e.trail.length > 0 ? 'Corrected entry' : e.status === 'reversed' ? 'Original entry' : 'Entry';
  const tail = e.status === 'reversed' ? ' — reversed' : '';
  blocks.push({ key: `self-${e.journalNumber}`, label: `${noun} ${journalId(e.journalNumber)} (${d(e.postingDate)})${tail}${by(e.postedBy)}`, lines: e.lines, struck: e.status === 'reversed' });
  return blocks;
}

/** A leg's amount in an opened entry, in its own Debit or Credit column: no sign on either side (ruling K9). */
export const legAmount = (l: { side: 'debit' | 'credit'; amount: string }): string => formatMoney(plain(cents(l.amount)));

/**
 * The journal form of a posted entry (POLY-242, ruling K8): every debit, then every credit, each side in the order given. A stable partition for
 * display only; the stored line order, the hash and the exports never pass through it. Every read-only view of a posted entry draws its legs through it.
 */
export function debitFirst<L extends { side: 'debit' | 'credit' }>(lines: readonly L[]): L[] {
  return [...lines.filter((l) => l.side === 'debit'), ...lines.filter((l) => l.side === 'credit')];
}
