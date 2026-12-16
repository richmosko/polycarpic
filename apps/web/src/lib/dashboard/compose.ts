// The dashboard's cards from the reads (POLY-63 view seam § compose.ts; DESIGN §5.2 #dashboard-book). Pure: no I/O, no clock, no float on
// money. The input shapes are the read seam's (reads-seam.md), written structurally so this module carries no package import.
import { fedText, institutionInitial, rangeDates, segmentWidths } from './view';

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


/** The dates under the chart and its accessible name; the year shows on both when they differ in year. */
export function chartDates(first: string, last: string): { first: string; last: string; label: string } {
  const { first: f, last: l } = rangeDates(first, last);
  return { first: f, last: l, label: `Net worth at book value, ${f} to ${l}` };
}

export type GroupKey = NatureClass | 'credit_card';
export type Range = '1m' | '1y';
/** One point of a row's sparkline: the row's book balance (what is owed, for a card) on that date. */
export interface SparkPoint { date: string; book: Decimal }
/** A row's series per range; null on a row that carries no sparkline (investment rows, until market value: POLY-237). */
export type SparkView = Record<Range, SparkPoint[]>;
/** When the row's feed last ran, and its words read against the load's one clock; null when no feed covers it. The page carries no clock of
 *  its own, so two loads of the same data differ only where the words do. */
export interface FedView { at: string | null; stale: boolean; attention: boolean; text: string }
export interface AccountRowView { key: string; name: string; subtype: string; initial: string; book: Decimal; to: 'custodial' | 'ledger'; spark: SparkView | null; fed: FedView | null }
export interface AccountGroupView { key: GroupKey; label: string; book: Decimal; accounts: AccountRowView[] }

/** The read seam's row series (seam.md): a cash row keyed by its custodial id, a Credit cards row by its ledger account id. */
export interface RowSeriesIn { key: string; points: readonly SparkPoint[] }
export interface FeedStateIn { custodialId: string; lastFedAt: string | null; attention: boolean }
type SeriesByRange = Readonly<Record<Range, readonly RowSeriesIn[]>>;

/** Older than this, a feed reads as stale (exactly 3 days is not). */
const STALE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

function rowsLookup(series: SeriesByRange, feeds: readonly FeedStateIn[], now: Date): { spark: (key: string) => SparkView; fed: (custodialId: string | null) => FedView | null } {
  const byRange = (r: Range): Map<string, SparkPoint[]> => new Map(series[r].map((s) => [s.key, s.points.map((p) => ({ date: p.date, book: p.book }))]));
  const m = byRange('1m');
  const y = byRange('1y');
  const fed = new Map(feeds.map((f) => [f.custodialId, f]));
  return {
    spark: (key) => ({ '1m': m.get(key) ?? [], '1y': y.get(key) ?? [] }),
    fed: (id) => {
      const f = id === null ? undefined : fed.get(id);
      if (!f) return null;
      const old = f.lastFedAt !== null && now.getTime() - Date.parse(f.lastFedAt) > STALE_AFTER_MS;
      return { at: f.lastFedAt, stale: f.attention || old, attention: f.attention, text: fedText(f.lastFedAt, now) };
    },
  };
}
type Lookup = ReturnType<typeof rowsLookup>;

const row = (a: { custodialId: string; name: string; institution: string; accountType: AccountType; book: Decimal }, nature: NatureClass, look: Lookup): AccountRowView => ({
  key: a.custodialId,
  name: a.name,
  subtype: `${TYPE_LABEL[a.accountType]} · ${a.institution}`,
  initial: institutionInitial(a.institution),
  book: a.book,
  to: 'custodial',
  // Only a cash row's ledger balance is its real balance at book value (DESIGN §5.2 "Sparkline").
  spark: nature === 'cash' ? look.spark(a.custodialId) : null,
  fed: look.fed(a.custodialId),
});

/** A row under Credit cards: a card account as any custodial row; one added by hand carries its own name's initial and goes to General Ledger.
 *  Each carries a sparkline of what it owes. */
const cardRow = (c: LiabilityAccountIn, look: Lookup): AccountRowView => {
  const base =
    c.custodialId !== null && c.institution !== null && c.accountType !== null
      ? { key: c.accountId, name: c.name, subtype: `${TYPE_LABEL[c.accountType]} · ${c.institution}`, initial: institutionInitial(c.institution), to: 'custodial' as const }
      : { key: c.accountId, name: c.name, subtype: 'Added by hand', initial: institutionInitial(c.name), to: 'ledger' as const };
  return { ...base, book: negate(c.owed), spark: look.spark(c.accountId), fed: look.fed(c.custodialId) };
};

/** Owed (positive) as the ledger's sign for a liability on screen: negative. */
const negate = (d: Decimal): Decimal => (d.startsWith('-') ? d.slice(1) : s4(d) === 0n ? d : `-${d}`);

/** The Accounts card: four nature groups in order, then Credit cards from liabilityAccounts in its own order (owed descending, then name),
 *  each shown owed as a negative, the header total being balanceSheet's credit_cards group negated. A group with no account is left out. */
export function accountCard(
  groups: readonly NatureGroupIn[],
  cards: readonly LiabilityAccountIn[],
  sheet: BalanceSheetIn,
  series: SeriesByRange,
  feeds: readonly FeedStateIn[],
  now: Date,
): AccountGroupView[] {
  const look = rowsLookup(series, feeds, now);
  const out: AccountGroupView[] = [];
  for (const n of NATURES) {
    const g = groups.find((x) => x.nature === n);
    // Left out only with no row and a $0.00 total (DESIGN §5.2): a class held outside custodial accounts still shows its book.
    if (!g || (g.accounts.length === 0 && zeroAtCents(g.book))) continue;
    out.push({ key: n, label: GROUP_LABEL[n], book: g.book, accounts: g.accounts.map((a) => row(a, n, look)) });
  }
  if (cards.length > 0) {
    const owed = sheet.liabilities.find((l) => l.systemKey === 'credit_cards')?.book ?? '0.0000';
    out.push({ key: 'credit_card', label: GROUP_LABEL.credit_card, book: negate(owed), accounts: cards.map((c) => cardRow(c, look)) });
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

