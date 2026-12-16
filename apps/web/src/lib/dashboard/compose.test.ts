// POLY-63 criteria 3, 4 and 5 and DESIGN §5.2 (#dashboard-book @ be1c0a3d): the dashboard's composition rules. Seam:
// process/cairn/reviews/POLY-63/view-seam.md § compose.ts @ ecb7b7a0. Every expected value is worked out here by hand from DESIGN's words;
// nothing is taken from the build.
import { describe, expect, it } from 'vitest';

const c = async (): Promise<any> => await import('./compose');

describe('wholeDollars: Summary legend amounts, whole dollars, half away from zero', () => {
  it.each([
    ['130000.0000', '$130,000'],
    ['6342.5000', '$6,343'],
    ['6342.4999', '$6,342'],
    ['0.5000', '$1'],
    ['-0.4900', '$0'],
    ['-1234.5000', '−$1,235'],
    ['1234567.0000', '$1,234,567'],
    ['0.0000', '$0'],
  ])('%s -> %s', async (d, want) => {
    const { wholeDollars } = await c();
    expect(wholeDollars(d)).toBe(want);
  });
});

describe('changeVisible (DESIGN: the whole change line is left out when both figures are $0.00)', () => {
  it.each([
    ['0.0000', '0.0000', false],
    ['0.0040', '0.0000', false],
    ['0.0000', '-0.0040', false],
    ['0.0050', '0.0000', true], // $0.01 at cents, as formatMoney rounds it
    ['0.0000', '-5.0000', true],
    ['5.0000', '0.0000', true],
    ['5.0000', '5.0000', true],
  ])('(%s, %s) -> %s', async (current, monthAgo, want) => {
    const { changeVisible } = await c();
    expect(changeVisible(current, monthAgo)).toBe(want);
  });
});

describe('chartDates: first and last date under the chart, and its accessible name', () => {
  it.each([
    ['2026-11-14', '2026-12-14', { first: 'Nov 14', last: 'Dec 14', label: 'Net worth at book value, Nov 14 to Dec 14' }],
    ['2025-12-14', '2026-12-14', { first: 'Dec 14, 2025', last: 'Dec 14, 2026', label: 'Net worth at book value, Dec 14, 2025 to Dec 14, 2026' }],
    ['2026-02-28', '2026-03-31', { first: 'Feb 28', last: 'Mar 31', label: 'Net worth at book value, Feb 28 to Mar 31' }],
    ['2026-01-01', '2026-01-01', { first: 'Jan 1', last: 'Jan 1', label: 'Net worth at book value, Jan 1 to Jan 1' }],
  ])('(%s, %s)', async (first, last, want) => {
    const { chartDates } = await c();
    expect(chartDates(first, last)).toEqual(want);
  });
  it('is UTC: the last day of a month never slips to the day before', async () => {
    const { chartDates } = await c();
    expect(chartDates('2026-03-01', '2026-12-31').first).toBe('Mar 1');
    expect(chartDates('2026-03-01', '2026-12-31').last).toBe('Dec 31');
  });
});

// One entity: checking and a brokerage (cash and marketable), two cards and a hand-added store card under Credit cards.
const C1 = 'c1111111-0000-0000-0000-000000000001';
const C2 = 'c2222222-0000-0000-0000-000000000002';
const C3 = 'c3333333-0000-0000-0000-000000000003';
const C4 = 'c4444444-0000-0000-0000-000000000004';
const A1 = 'a1111111-0000-0000-0000-000000000001';
const A2 = 'a2222222-0000-0000-0000-000000000002';
const A3 = 'a3333333-0000-0000-0000-000000000003';
const chk = { custodialId: C1, name: 'Primary Checking', institution: 'Bank Y', accountType: 'checking' };
const brk = { custodialId: C2, name: 'Brokerage', institution: 'Custodian X', accountType: 'brokerage' };
const groups = (alternative = '0.0000') => [
  { nature: 'cash', book: '1500.0000', accounts: [{ ...chk, book: '1000.0000' }, { ...brk, book: '500.0000' }] },
  { nature: 'fixed_income', book: '0.0000', accounts: [] },
  { nature: 'marketable', book: '300.0000', accounts: [{ ...brk, book: '300.0000' }] },
  { nature: 'alternative', book: alternative, accounts: [] },
];
const cards = [
  { accountId: A1, custodialId: C3, name: 'Visa', institution: 'Bank Y', accountType: 'credit_card', owed: '40.0000' },
  { accountId: A2, custodialId: null, name: 'store card', institution: null, accountType: null, owed: '25.0000' },
  { accountId: A3, custodialId: C4, name: 'Visa Two', institution: 'Bank Z', accountType: 'credit_card', owed: '0.0000' },
];
const g = (number: string, name: string, systemKey: string | null, nature: string | null, book: string) => ({ accountId: `id-${number}`, number, name, systemKey, nature, book });
const sheet = {
  assets: [
    g('1100', 'Cash and cash equivalents', 'cash', 'cash', '1500.0000'),
    g('1200', 'Fixed income securities', 'fixed_income', 'fixed_income', '0.0000'),
    g('1300', 'Marketable securities', 'marketable', 'marketable', '300.0000'),
    g('1400', 'Alternative investment assets', 'alternative', 'alternative', '0.0000'),
    g('1450', 'Boat', null, null, '5000.0000'),
    g('1500', 'Cash in Transit', 'cash_in_transit', null, '12.5000'),
    g('1900', 'Suspense', 'suspense', null, '0.0000'),
  ],
  liabilities: [
    g('2100', 'Credit cards', 'credit_cards', null, '65.0000'),
    g('2300', 'Income tax payable', null, null, '1000.0000'),
    g('2450', 'Boat loan', null, null, '3000.0000'),
    g('2500', 'Deposits held', null, null, '0.0040'),
  ],
};

// POLY-226: accountCard takes the rows' series, the feeds and the clock (seam.md); with none, cash and card rows keep an empty slot, no row a fed line.
const NONE = [{ '1m': [], '1y': [] }, [], new Date('2026-12-14T14:10:00Z')] as const;

describe('accountCard (criterion 4; DESIGN §5.2 Accounts card and Credit cards group)', () => {
  it('nature groups in order with their rows, then Credit cards from liabilityAccounts in its order, owed shown negative; empty zero groups left out', async () => {
    const { accountCard } = await c();
    expect(accountCard(groups(), cards, sheet, ...NONE)).toEqual([
      { key: 'cash', label: 'Cash and cash equivalents', book: '1500.0000', accounts: [
        { key: C1, name: 'Primary Checking', subtype: 'Checking · Bank Y', initial: 'B', book: '1000.0000', to: 'custodial', spark: { '1m': [], '1y': [] }, fed: null },
        { key: C2, name: 'Brokerage', subtype: 'Brokerage · Custodian X', initial: 'C', book: '500.0000', to: 'custodial', spark: { '1m': [], '1y': [] }, fed: null },
      ] },
      { key: 'marketable', label: 'Marketable securities', book: '300.0000', accounts: [
        { key: C2, name: 'Brokerage', subtype: 'Brokerage · Custodian X', initial: 'C', book: '300.0000', to: 'custodial', spark: null, fed: null },
      ] },
      { key: 'credit_card', label: 'Credit cards', book: '-65.0000', accounts: [
        { key: A1, name: 'Visa', subtype: 'Credit card · Bank Y', initial: 'B', book: '-40.0000', to: 'custodial', spark: { '1m': [], '1y': [] }, fed: null },
        { key: A2, name: 'store card', subtype: 'Added by hand', initial: 'S', book: '-25.0000', to: 'ledger', spark: { '1m': [], '1y': [] }, fed: null },
        { key: A3, name: 'Visa Two', subtype: 'Credit card · Bank Z', initial: 'B', book: '0.0000', to: 'custodial', spark: { '1m': [], '1y': [] }, fed: null },
      ] },
    ]);
  });
  it('the Credit cards header is balanceSheet\'s credit_cards group negated, not a sum of the rows', async () => {
    const { accountCard } = await c();
    const odd = { ...sheet, liabilities: sheet.liabilities.map((x) => (x.systemKey === 'credit_cards' ? { ...x, book: '70.0000' } : x)) };
    expect(accountCard(groups(), cards, odd, ...NONE).find((x: any) => x.key === 'credit_card').book).toBe('-70.0000');
  });
  it('a nature group with no row but a book that is not $0.00 is still shown (DESIGN: only "no row and a $0.00 total" is left out)', async () => {
    const { accountCard } = await c();
    const alt = accountCard(groups('6900.0000'), cards, sheet, ...NONE).find((x: any) => x.key === 'alternative');
    expect(alt).toEqual({ key: 'alternative', label: 'Alternative investment assets', book: '6900.0000', accounts: [] });
  });
  it('no card: no Credit cards group; cards only: only the Credit cards group', async () => {
    const { accountCard } = await c();
    expect(accountCard(groups(), [], { ...sheet, liabilities: [] }, ...NONE).map((x: any) => x.key)).toEqual(['cash', 'marketable']);
    const none = groups().map((x) => ({ ...x, book: '0.0000', accounts: [] }));
    expect(accountCard(none, [cards[2]], sheet, ...NONE).map((x: any) => x.key)).toEqual(['credit_card']);
  });
  it('rows keep the read\'s order: web never re-sorts', async () => {
    const { accountCard } = await c();
    const reversed = [...cards].reverse();
    expect(accountCard(groups(), reversed, sheet, ...NONE).at(-1).accounts.map((a: any) => a.key)).toEqual([A3, A2, A1]);
  });
});

describe('summary (criterion 5; DESIGN §5.2 Summary)', () => {
  it('assets: nature classes and Other assets (every asset group with no nature), zero left out, largest first, colours and links by key', async () => {
    const { summary } = await c();
    const s = summary(groups(), sheet);
    expect(s.assets).toEqual([
      { key: 'other', label: 'Other assets', amount: '5012.5000', whole: '$5,013', to: 'ledger', color: 'var(--chart-3)', width: 73.6 },
      { key: 'cash', label: 'Cash and cash equivalents', amount: '1500.0000', whole: '$1,500', to: 'custodial', color: 'var(--positive)', width: 22 },
      { key: 'marketable', label: 'Marketable securities', amount: '300.0000', whole: '$300', to: 'custodial', color: 'var(--chart-1)', width: 4.4 },
    ]);
  });
  it('liabilities: each top-level liability group by its name, zero at cents left out, largest first; Credit cards to Custodial Accounts in --warning, the rest to General Ledger', async () => {
    const { summary } = await c();
    const s = summary(groups(), sheet);
    expect(s.liabilities.map((r: any) => [r.label, r.amount, r.whole, r.to, r.color, r.width])).toEqual([
      ['Boat loan', '3000.0000', '$3,000', 'ledger', 'var(--chart-1)', 73.8],
      ['Income tax payable', '1000.0000', '$1,000', 'ledger', 'var(--chart-2)', 24.6],
      ['Credit cards', '65.0000', '$65', 'custodial', 'var(--warning)', 1.6],
    ]);
  });
  it('the Credit cards row is the same sum as the Accounts card header, unsigned', async () => {
    const { summary, accountCard } = await c();
    const head = accountCard(groups(), cards, sheet, ...NONE).find((x: any) => x.key === 'credit_card').book;
    expect(summary(groups(), sheet).liabilities.find((r: any) => r.label === 'Credit cards').amount).toBe(head.replace('-', ''));
  });
  it('the other liability colours cycle --chart-1 .. --chart-5', async () => {
    const { summary } = await c();
    const many = { ...sheet, liabilities: Array.from({ length: 6 }, (_, i) => g(`26${i}0`, `Loan ${'ABCDEF'[i]}`, null, null, `${600 - i * 10}.0000`)) };
    expect(summary(groups(), many).liabilities.map((r: any) => r.color)).toEqual(['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-1)']);
  });
  it('nothing to sum: both sides empty (the page draws Summary\'s empty state)', async () => {
    const { summary } = await c();
    const zero = { assets: sheet.assets.map((x) => ({ ...x, book: '0.0000' })), liabilities: sheet.liabilities.map((x) => ({ ...x, book: '0.0000' })) };
    expect(summary(groups().map((x) => ({ ...x, book: '0.0000' })), zero)).toEqual({ assets: [], liabilities: [] });
  });
});
