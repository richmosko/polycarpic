// POLY-108 ledger unit: rollUp (pure) with the figures DESIGN draws on #no-prices (custodial-accounts.html) as the fixture.
// Every string is asserted exactly, including null (arch-ruling.md 3 and 9.1 items 7 and 8). Each case names its mutant.
// Red today: src/custodial.ts does not exist.
import { describe, expect, it } from 'vitest';
import { TYPE_GROUP_LABELS, rollUp, type CustodialItem } from './custodial.ts';

let n = 0;
const item = (o: Partial<CustodialItem> & Pick<CustodialItem, 'name' | 'institution' | 'accountType' | 'book'>): CustodialItem => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  numberLast4: null,
  createdAt: `2026-01-${String(n).padStart(2, '0')}T00:00:00.000Z`,
  cash: null,
  market: null,
  unrealized: null,
  ...o,
});
const cashOnly = (b: string) => ({ book: b, cash: b, market: b, unrealized: '0.0000' });

/** The six accounts of the drawn #no-prices page, in creation order. */
const drawn = (): CustodialItem[] => [
  item({ name: 'Brokerage', institution: 'Custodian X', accountType: 'brokerage', numberLast4: '4821', book: '200110.0000', cash: '13504.9800' }),
  item({ name: 'Roth IRA', institution: 'Custodian X', accountType: 'brokerage', numberLast4: '0917', ...cashOnly('4000.0000') }),
  item({ name: 'Primary Checking', institution: 'Bank Y', accountType: 'checking', numberLast4: '1234', ...cashOnly('17634.7500') }),
  item({ name: 'Savings', institution: 'Bank Y', accountType: 'savings', numberLast4: '5678', ...cashOnly('1000.0000') }),
  item({ name: 'Visa', institution: 'Bank Y', accountType: 'credit_card', numberLast4: '2208', book: '-1204.0000', market: '-1204.0000' }),
  item({ name: 'Crypto Wallet', institution: 'Coinbase', accountType: 'crypto_wallet', book: '6900.0000', cash: '0.0000' }),
];
const view = (g: { key: string; label: string; count: number; market: string | null; book: string; cash: string | null }) =>
  [g.label, g.count, g.market, g.book, g.cash];

describe('rollUp on the drawn #no-prices figures', () => {
  // Mutants: sorted by name or creation instead of book; a card's cash counted as 0 (Bank Y cash would still be 18634.75, so the null is asserted below).
  it('institution groups sort by book descending, with the drawn group figures', () => {
    const r = rollUp(drawn());
    expect(r.byInstitution.map(view)).toEqual([
      ['Custodian X', 2, null, '204110.0000', '17504.9800'],
      ['Bank Y', 3, '17430.7500', '17430.7500', '18634.7500'],
      ['Coinbase', 1, null, '6900.0000', '0.0000'],
    ]);
  });
  // Mutant: accounts left in creation order; the card's book dropped or sign-flipped inside its group.
  it('accounts inside a group sort by book descending, the card as an exact negative string', () => {
    const bankY = rollUp(drawn()).byInstitution[1]!;
    expect(bankY.accounts.map((a) => [a.name, a.book])).toEqual([['Primary Checking', '17634.7500'], ['Savings', '1000.0000'], ['Visa', '-1204.0000']]);
  });
  // Mutants: card excluded from a group's book; a card's missing cash read as zero; market computed as book for a non-cash member.
  it('type groups come in the fixed order, a type with no account draws none, and the card group has market and book but no cash', () => {
    const t = rollUp(drawn()).byType;
    // labels are ruled in addendum 2: display text, exported as TYPE_GROUP_LABELS
    expect(t.map((g) => g.label)).toEqual(['Checking', 'Savings', 'Brokerage', 'Crypto exchanges', 'Credit cards']);
    expect(t.map((g) => [g.key, g.count, g.market, g.book, g.cash])).toEqual([
      ['checking', 1, '17634.7500', '17634.7500', '17634.7500'],
      ['savings', 1, '1000.0000', '1000.0000', '1000.0000'],
      ['brokerage', 2, null, '204110.0000', '17504.9800'],
      ['crypto_wallet', 1, null, '6900.0000', '0.0000'],
      ['credit_card', 1, '-1204.0000', '-1204.0000', null],
    ]);
    expect(t.map((g) => g.key)).toEqual(['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card']);
  });
  // Mutants: the card in book (229644.75 - 1204), owed asserted by magnitude, net from market when market is null, floats.
  it('totals: count covers cards, book and cash do not, owed is the card book, net book value follows', () => {
    expect(rollUp(drawn()).totals).toEqual({
      count: 6, market: null, book: '229644.7500', cash: '36139.7300', unrealized: null, owed: '-1204.0000', net: '228440.7500', netOf: 'book',
    });
  });
  // Mutant: dash propagation checked one way only (item 8): with only cash-only members the group and the total keep market.
  it('a group of cash-only members keeps market, and one non-cash member nulls the group and the total', () => {
    const cashOnlyItems = drawn().filter((i) => i.accountType === 'checking' || i.accountType === 'savings' || i.name === 'Roth IRA');
    const r = rollUp(cashOnlyItems);
    expect(r.byInstitution.find((g) => g.label === 'Bank Y')!.market).toBe('18634.7500');
    expect(r.totals).toMatchObject({ count: 3, market: '22634.7500', book: '22634.7500', cash: '22634.7500', unrealized: '0.0000', owed: null });
    const mixed = rollUp([...cashOnlyItems, drawn()[5]!]);
    expect(mixed.totals.market).toBeNull();
    expect(mixed.totals.unrealized).toBeNull();
    expect(mixed.totals.book).toBe('29534.7500');
  });
  // Mutants: net always from book; owed present without a card.
  it('with a card and all-cash members net is of market; with no card owed is null', () => {
    const t = rollUp([item({ name: 'C', institution: 'Bank Y', accountType: 'checking', ...cashOnly('100.0000') }),
      item({ name: 'Visa', institution: 'Bank Y', accountType: 'credit_card', book: '-30.0000', market: '-30.0000' })]).totals;
    expect(t).toMatchObject({ count: 2, market: '100.0000', book: '100.0000', owed: '-30.0000', net: '70.0000', netOf: 'market' });
    // addendum 2, item 2: with owed null, net is null; netOf follows market (set) else book
    const noCard = rollUp(drawn().slice(0, 4)).totals;
    expect([noCard.owed, noCard.net, noCard.netOf]).toEqual([null, null, 'book']);
    const allCash = rollUp([item({ name: 'C', institution: 'Bank Y', accountType: 'checking', ...cashOnly('100.0000') })]).totals;
    expect([allCash.owed, allCash.net, allCash.netOf]).toEqual([null, null, 'market']);
  });
  it('TYPE_GROUP_LABELS holds exactly the five texts, and no tax_authority', () => {
    expect(TYPE_GROUP_LABELS).toEqual({ checking: 'Checking', savings: 'Savings', brokerage: 'Brokerage', crypto_wallet: 'Crypto exchanges', credit_card: 'Credit cards' });
  });
  // arch-ruling Addendum 3 item 4 (supersedes Addendum 1 item 6): over no asset items the four totals are zero, not null
  it('no items: count 0, four zero totals, owed and net null, netOf market, no groups [red if: a total is null, or the some-guard stays]', () => {
    const r = rollUp([]);
    expect(r.totals).toEqual({ count: 0, market: '0.0000', book: '0.0000', cash: '0.0000', unrealized: '0.0000', owed: null, net: null, netOf: 'market' });
    expect(r.byInstitution).toEqual([]);
    expect(r.byType).toEqual([]);
  });
  it('cards only: four zero totals, owed and net are the cards, netOf market [red if: the totals are null, net is null, or netOf is book]', () => {
    const t = rollUp([item({ name: 'Visa', institution: 'Bank Y', accountType: 'credit_card', book: '-1204.0000', market: '-1204.0000' })]).totals;
    expect(t).toEqual({ count: 1, market: '0.0000', book: '0.0000', cash: '0.0000', unrealized: '0.0000', owed: '-1204.0000', net: '-1204.0000', netOf: 'market' });
  });
  it('a card plus an asset holding more than cash: market and unrealized null, net is book plus owed, netOf book [red if: the zero rule hides a missing price]', () => {
    const t = rollUp([
      item({ name: 'Brokerage', institution: 'Custodian X', accountType: 'brokerage', book: '1000.0000', cash: '100.0000' }),
      item({ name: 'Visa', institution: 'Bank Y', accountType: 'credit_card', book: '-300.0000', market: '-300.0000' }),
    ]).totals;
    expect(t).toEqual({ count: 2, market: null, book: '1000.0000', cash: '100.0000', unrealized: null, owed: '-300.0000', net: '700.0000', netOf: 'book' });
  });
  it('a card plus cash-only accounts: figures show, no null anywhere in the four, netOf market [red if: any card forces null]', () => {
    const t = rollUp([
      item({ name: 'Checking', institution: 'Bank Y', accountType: 'checking', ...cashOnly('500.0000') }),
      item({ name: 'Visa', institution: 'Bank Y', accountType: 'credit_card', book: '-300.0000', market: '-300.0000' }),
    ]).totals;
    expect(t).toEqual({ count: 2, market: '500.0000', book: '500.0000', cash: '500.0000', unrealized: '0.0000', owed: '-300.0000', net: '200.0000', netOf: 'market' });
  });
});

describe('rollUp grouping rules', () => {
  // Mutant: case- or space-sensitive key (item 3): "Bank Y" and " bank y" are one group, labelled by the earliest-created spelling.
  it('institution key is lower(btrim) and the label is the earliest-created spelling, ties by id', () => {
    const a = item({ name: 'A', institution: ' bank y ', accountType: 'checking', ...cashOnly('1.0000') });
    const b = item({ name: 'B', institution: 'Bank Y', accountType: 'savings', ...cashOnly('2.0000') });
    const g = rollUp([b, a]).byInstitution;
    expect(g.map((x) => [x.key, x.label, x.count])).toEqual([['bank y', ' bank y ', 2]]);
    const same = { createdAt: '2026-03-01T00:00:00.000Z' };
    const lo = item({ name: 'A', institution: 'Zed', accountType: 'checking', ...cashOnly('1.0000'), ...same, id: '00000000-0000-4000-8000-00000000000a' });
    const hi = item({ name: 'B', institution: 'ZED', accountType: 'checking', ...cashOnly('1.0000'), ...same, id: '00000000-0000-4000-8000-00000000000b' });
    expect(rollUp([hi, lo]).byInstitution[0]!.label).toBe('Zed');
  });
  // Mutant: ties left in input order.
  it('groups with equal book sort by label ascending; members with equal book by name, then id', () => {
    const g = rollUp([item({ name: 'q', institution: 'Beta', accountType: 'checking', ...cashOnly('5.0000') }),
      item({ name: 'p', institution: 'Alpha', accountType: 'checking', ...cashOnly('5.0000') })]).byInstitution;
    expect(g.map((x) => x.label)).toEqual(['Alpha', 'Beta']);
    const m = rollUp([item({ name: 'b', institution: 'S', accountType: 'checking', ...cashOnly('1.0000') }),
      item({ name: 'a', institution: 'S', accountType: 'savings', ...cashOnly('1.0000') })]).byType;
    expect(m.map((x) => x.accounts[0]!.name)).toEqual(['b', 'a']); // type order, not name
    const inType = rollUp([item({ name: 'b', institution: 'S', accountType: 'checking', ...cashOnly('1.0000') }),
      item({ name: 'a', institution: 'T', accountType: 'checking', ...cashOnly('1.0000') })]).byType[0]!;
    expect(inType.accounts.map((x) => x.name)).toEqual(['a', 'b']);
  });
  // Mutant: float sums (item: decimal strings summed as scaled bigints).
  it('sums are exact at the edge of 16 integer digits and 4 decimals', () => {
    const t = rollUp([item({ name: 'a', institution: 'S', accountType: 'checking', ...cashOnly('9999999999999999.9999') }),
      item({ name: 'b', institution: 'S', accountType: 'checking', ...cashOnly('0.0001') }),
      item({ name: 'c', institution: 'S', accountType: 'checking', ...cashOnly('-0.0002') })]).totals;
    expect(t.book).toBe('9999999999999999.9998');
  });
  it('rollUp does not mutate its input', () => {
    const items = drawn();
    const copy = JSON.stringify(items);
    rollUp(items);
    expect(JSON.stringify(items)).toBe(copy);
  });
});
