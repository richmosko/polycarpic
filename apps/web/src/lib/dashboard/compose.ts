// The dashboard's cards from the reads (POLY-63 view seam § compose.ts; DESIGN §5.2 #dashboard-book). Pure: no I/O, no clock, no float on
// money. The input shapes are the read seam's (reads-seam.md), written structurally so this module carries no package import.
import { institutionInitial, segmentWidths } from './view';

type Decimal = string;
export type NatureClass = 'cash' | 'fixed_income' | 'marketable' | 'alternative';
type AccountType = 'checking' | 'savings' | 'brokerage' | 'crypto_wallet' | 'credit_card' | 'tax_authority';

export interface NatureGroupIn {
  nature: NatureClass;
  book: Decimal;
  accounts: readonly { custodialId: string; name: string; institution: string; accountType: AccountType; book: Decimal }[];
}
export interface LiabilityAccountIn { accountId: string; custodialId: string | null; name: string; institution: string | null; accountType: AccountType | null; owed: Decimal }
export interface SheetGroupIn { accountId: string; name: string; systemKey: string | null; nature: NatureClass | null; book: Decimal }
export interface BalanceSheetIn { assets: readonly SheetGroupIn[]; liabilities: readonly SheetGroupIn[] }

const NATURES: readonly NatureClass[] = ['cash', 'fixed_income', 'marketable', 'alternative'];
const GROUP_LABEL: Readonly<Record<NatureClass | 'credit_card', string>> = {
  cash: 'Cash and cash equivalents',
  fixed_income: 'Fixed income securities',
  marketable: 'Marketable securities',
  alternative: 'Alternative investment assets',
  credit_card: 'Credit cards',
};
/** A custodial account type's words (also the search dialog's account rows). */
export const TYPE_LABEL: Readonly<Record<AccountType, string>> = {
  checking: 'Checking',
  savings: 'Savings',
  brokerage: 'Brokerage',
  crypto_wallet: 'Crypto exchange',
  credit_card: 'Credit card',
  tax_authority: 'Tax authority',
};

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;
/** Scaled to 4 places, exact (the reads' form). */
function s4(d: Decimal): bigint {
  const m = DECIMAL.exec(d);
  if (!m) throw new TypeError('not a decimal string');
  const v = BigInt(m[2]! + (m[3] ?? '').padEnd(4, '0').slice(0, 4));
  return m[1] === '-' ? -v : v;
}
function d4(v: bigint): Decimal {
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(5, '0');
  return `${neg ? '-' : ''}${s.slice(0, -4)}.${s.slice(-4)}`;
}
const sum = (xs: readonly Decimal[]): Decimal => d4(xs.reduce((t, x) => t + s4(x), 0n));
/** Zero once rounded to cents, half away from zero. */
const zeroAtCents = (d: Decimal): boolean => {
  const v = s4(d);
  return (v < 0n ? -v : v) < 50n;
};

/** Legend amounts: whole dollars, half away from zero. */
export function wholeDollars(d: Decimal): string {
  const v = s4(d);
  const abs = v < 0n ? -v : v;
  let dollars = abs / 10000n;
  if (abs % 10000n >= 5000n) dollars += 1n;
  const text = dollars.toString().replace(/\B(?=(\d{3})+$)/g, ',');
  return `${v < 0n && dollars !== 0n ? '−' : ''}$${text}`;
}

/** The change line shows unless both figures are $0.00. */
export function changeVisible(current: Decimal, monthAgo: Decimal): boolean {
  return !(zeroAtCents(current) && zeroAtCents(monthAgo));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d: string, year: boolean): string => {
  const [y, m, day] = d.split('-');
  return `${MONTHS[Number(m) - 1]} ${Number(day)}${year ? `, ${y}` : ''}`;
};

/** The dates under the chart and its accessible name; the year shows on both when they differ in year. */
export function chartDates(first: string, last: string): { first: string; last: string; label: string } {
  const year = first.slice(0, 4) !== last.slice(0, 4);
  const f = short(first, year);
  const l = short(last, year);
  return { first: f, last: l, label: `Net worth at book value, ${f} to ${l}` };
}

export type GroupKey = NatureClass | 'credit_card';
export interface AccountRowView { key: string; name: string; subtype: string; initial: string; book: Decimal; to: 'custodial' | 'ledger' }
export interface AccountGroupView { key: GroupKey; label: string; book: Decimal; accounts: AccountRowView[] }

const row = (a: { custodialId: string; name: string; institution: string; accountType: AccountType; book: Decimal }): AccountRowView => ({
  key: a.custodialId,
  name: a.name,
  subtype: `${TYPE_LABEL[a.accountType]} · ${a.institution}`,
  initial: institutionInitial(a.institution),
  book: a.book,
  to: 'custodial',
});

/** A row under Credit cards: a card account as any custodial row; one added by hand carries its own name's initial and goes to General Ledger. */
const cardRow = (c: LiabilityAccountIn): AccountRowView =>
  c.custodialId !== null && c.institution !== null && c.accountType !== null
    ? { ...row({ custodialId: c.custodialId, name: c.name, institution: c.institution, accountType: c.accountType, book: negate(c.owed) }), key: c.accountId }
    : { key: c.accountId, name: c.name, subtype: 'Added by hand', initial: institutionInitial(c.name), book: negate(c.owed), to: 'ledger' };

/** Owed (positive) as the ledger's sign for a liability on screen: negative. */
const negate = (d: Decimal): Decimal => (d.startsWith('-') ? d.slice(1) : s4(d) === 0n ? d : `-${d}`);

/** The Accounts card: four nature groups in order, then Credit cards from liabilityAccounts in its own order (owed descending, then name),
 *  each shown owed as a negative, the header total being balanceSheet's credit_cards group negated. A group with no account is left out. */
export function accountCard(groups: readonly NatureGroupIn[], cards: readonly LiabilityAccountIn[], sheet: BalanceSheetIn): AccountGroupView[] {
  const out: AccountGroupView[] = [];
  for (const n of NATURES) {
    const g = groups.find((x) => x.nature === n);
    // Left out only with no row and a $0.00 total (DESIGN §5.2): a class held outside custodial accounts still shows its book.
    if (!g || (g.accounts.length === 0 && zeroAtCents(g.book))) continue;
    out.push({ key: n, label: GROUP_LABEL[n], book: g.book, accounts: g.accounts.map(row) });
  }
  if (cards.length > 0) {
    const owed = sheet.liabilities.find((l) => l.systemKey === 'credit_cards')?.book ?? '0.0000';
    out.push({ key: 'credit_card', label: GROUP_LABEL.credit_card, book: negate(owed), accounts: cards.map(cardRow) });
  }
  return out;
}

export interface LegendRow { key: string; label: string; amount: Decimal; whole: string; to: 'custodial' | 'ledger'; color: string; width: number }

const ASSET_COLOR: Readonly<Record<NatureClass | 'other', string>> = {
  other: 'var(--chart-3)',
  marketable: 'var(--chart-1)',
  fixed_income: 'var(--chart-2)',
  cash: 'var(--positive)',
  alternative: 'var(--chart-4)',
};
const LIABILITY_CYCLE = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

type Draft = Omit<LegendRow, 'width' | 'whole'>;
function finish(rows: Draft[]): LegendRow[] {
  const kept = rows
    .filter((r) => !zeroAtCents(r.amount))
    .sort((a, b) => {
      const d = s4(b.amount) - s4(a.amount);
      return d > 0n ? 1 : d < 0n ? -1 : a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
    });
  const widths = segmentWidths(kept.map((r) => r.amount));
  return kept.map((r, i) => ({ ...r, whole: wholeDollars(r.amount), width: widths[i]! }));
}

/** Summary: asset classes plus Other assets, and the chart's liability groups; zero rows out, largest first. */
export function summary(groups: readonly NatureGroupIn[], sheet: BalanceSheetIn): { assets: LegendRow[]; liabilities: LegendRow[] } {
  const assets: Draft[] = NATURES.map((n) => ({
    key: n,
    label: GROUP_LABEL[n],
    amount: groups.find((g) => g.nature === n)?.book ?? '0.0000',
    to: 'custodial' as const,
    color: ASSET_COLOR[n],
  }));
  assets.push({ key: 'other', label: 'Other assets', amount: sum(sheet.assets.filter((g) => g.nature === null).map((g) => g.book)), to: 'ledger', color: ASSET_COLOR.other });
  const liabilities: Draft[] = sheet.liabilities.map((g) => {
    const card = g.systemKey === 'credit_cards';
    return { key: g.accountId, label: g.name, amount: g.book, to: card ? ('custodial' as const) : ('ledger' as const), color: card ? 'var(--warning)' : '' };
  });
  // Colours follow the order shown: the card group keeps --warning, the rest take the chart series in turn.
  let next = 0;
  const shown = finish(liabilities).map((r) => (r.color ? r : { ...r, color: LIABILITY_CYCLE[next++ % LIABILITY_CYCLE.length]! }));
  return { assets: finish(assets), liabilities: shown };
}

