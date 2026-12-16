// POLY-226: the rows' sparklines and last-fed line, pure. Seam: process/cairn/reviews/POLY-226/seam.md. Drawn truth: DESIGN 5.2 (Last fed,
// Sparkline) and styled-screens/dashboard.html#rows. Every expected value is worked out here by hand from DESIGN's words and the drawing.
import { describe, expect, it } from 'vitest';

const c = async (): Promise<any> => await import('./compose');
const v = async (): Promise<any> => await import('./view');

const NOW = new Date('2026-12-14T14:10:00Z');
const C1 = 'c1111111-0000-0000-0000-000000000001';
const C2 = 'c2222222-0000-0000-0000-000000000002';
const C3 = 'c3333333-0000-0000-0000-000000000003';
const C5 = 'c5555555-0000-0000-0000-000000000005';
const A1 = 'a1111111-0000-0000-0000-000000000001';
const A2 = 'a2222222-0000-0000-0000-000000000002';
const chk = { custodialId: C1, name: 'Bank Y checking', institution: 'Bank Y', accountType: 'checking' };
const brk = { custodialId: C2, name: 'Custodian X brokerage', institution: 'Custodian X', accountType: 'brokerage' };
const sav = { custodialId: C5, name: 'Bank Y savings', institution: 'Bank Y', accountType: 'savings' };
const groups = [
  { nature: 'cash', book: '41139.7300', accounts: [{ ...chk, book: '17634.7500' }, { ...brk, book: '18504.9800' }, { ...sav, book: '5000.0000' }] },
  { nature: 'fixed_income', book: '58200.0000', accounts: [{ ...brk, book: '58200.0000' }] },
  { nature: 'marketable', book: '98412.5000', accounts: [{ ...brk, book: '98412.5000' }] },
  { nature: 'alternative', book: '0.0000', accounts: [] },
];
const cards = [
  { accountId: A1, custodialId: C3, name: 'Bank Y Visa', institution: 'Bank Y', accountType: 'credit_card', owed: '1204.3700' },
  { accountId: A2, custodialId: null, name: 'Hardware store card', institution: null, accountType: null, owed: '214.9900' },
];
const sheet = { assets: [], liabilities: [{ accountId: 'g', name: 'Credit cards', systemKey: 'credit_cards', nature: null, book: '1419.3600' }] };
const pts = (...xs: [string, string][]) => xs.map(([date, book]) => ({ date, book }));
const series = {
  '1m': [
    { key: C1, points: pts(['2026-11-14', '15820.0000'], ['2026-12-14', '17634.7500']) },
    { key: C2, points: pts(['2026-11-14', '21200.0000'], ['2026-12-14', '18504.9800']) },
    { key: C5, points: pts(['2026-12-14', '5000.0000']) },
    { key: A1, points: pts(['2026-11-14', '812.4000'], ['2026-12-14', '1204.3700']) },
    { key: A2, points: pts(['2026-11-14', '0.0000'], ['2026-12-14', '214.9900']) },
  ],
  '1y': [{ key: C1, points: pts(['2025-12-14', '9000.0000'], ['2026-12-14', '17634.7500']) }],
};
const feeds = [
  { custodialId: C1, lastFedAt: '2026-12-13T22:10:00.000Z', attention: false },
  { custodialId: C2, lastFedAt: '2026-12-13T22:10:00.000Z', attention: false },
  { custodialId: C3, lastFedAt: '2026-12-13T22:10:00.000Z', attention: false },
  { custodialId: C5, lastFedAt: null, attention: false },
];
const card = async (s = series, f = feeds, now = NOW): Promise<any[]> => (await c()).accountCard(groups, cards, sheet, s, f, now);
const rowOf = (out: any[], group: string, key: string) => out.find((g) => g.key === group).accounts.find((r: any) => r.key === key);

describe('accountCard: spark (DESIGN 5.2 Sparkline: cash and card rows only)', () => {
  it('a cash row carries its series for both ranges, keyed by its custodial', async () => {
    const out = await card();
    expect(rowOf(out, 'cash', C1).spark).toEqual({ '1m': series['1m'][0]!.points, '1y': series['1y'][0]!.points });
  });
  it('a brokerage\'s cash row has a spark; its fixed income and marketable rows have none, though they share its custodial key', async () => {
    const out = await card();
    expect(rowOf(out, 'cash', C2).spark['1m']).toEqual(series['1m'][1]!.points);
    expect(rowOf(out, 'fixed_income', C2).spark).toBeNull();
    expect(rowOf(out, 'marketable', C2).spark).toBeNull();
  });
  it('a card row (custodial or hand-made) carries its owed series keyed by its ledger account', async () => {
    const out = await card();
    expect(rowOf(out, 'credit_card', A1).spark['1m']).toEqual(series['1m'][3]!.points);
    expect(rowOf(out, 'credit_card', A2).spark['1m']).toEqual(series['1m'][4]!.points);
  });
  it('a range with no entry for the row keeps the slot: an empty list, never null', async () => {
    const out = await card();
    expect(rowOf(out, 'cash', C2).spark['1y']).toEqual([]);
    expect(rowOf(out, 'credit_card', A1).spark['1y']).toEqual([]);
  });
  it('one point is kept as given (the screen draws nothing, the slot stays)', async () => {
    expect(rowOf(await card(), 'cash', C5).spark['1m']).toEqual(pts(['2026-12-14', '5000.0000']));
  });
});

describe('accountCard: fed (DESIGN 5.2 Last fed)', () => {
  it('a fed row carries the time, not stale, no attention', async () => {
    expect(rowOf(await card(), 'cash', C1).fed).toEqual({ at: '2026-12-13T22:10:00.000Z', stale: false, attention: false, text: 'Fed 16 hours ago', title: 'Last fed Dec 13, 2026, 22:10 UTC' });
  });
  it('a brokerage listed under several groups says the same on each row', async () => {
    const out = await card();
    const want = { at: '2026-12-13T22:10:00.000Z', stale: false, attention: false, text: 'Fed 16 hours ago', title: 'Last fed Dec 13, 2026, 22:10 UTC' };
    for (const gk of ['cash', 'fixed_income', 'marketable']) expect(rowOf(out, gk, C2).fed, gk).toEqual(want);
  });
  it('a card row finds its feed by the card\'s custodial; a hand-made card has no line (null)', async () => {
    const out = await card();
    expect(rowOf(out, 'credit_card', A1).fed).toEqual({ at: '2026-12-13T22:10:00.000Z', stale: false, attention: false, text: 'Fed 16 hours ago', title: 'Last fed Dec 13, 2026, 22:10 UTC' });
    expect(rowOf(out, 'credit_card', A2).fed).toBeNull();
  });
  it('a custodial no feed covers has no line (null)', async () => {
    expect(rowOf(await card(series, feeds.filter((f) => f.custodialId !== C1)), 'cash', C1).fed).toBeNull();
  });
  it('linked, not yet run: at null, not stale', async () => {
    expect(rowOf(await card(), 'cash', C5).fed).toEqual({ at: null, stale: false, attention: false, text: 'Not fed yet', title: null });
  });
  it('not yet fed, and its only run failed: at null, stale (the attention makes it so)', async () => {
    const f = [{ custodialId: C5, lastFedAt: null, attention: true }];
    expect(rowOf(await card(series, f), 'cash', C5).fed).toEqual({ at: null, stale: true, attention: true, text: 'Not fed yet', title: null });
  });
  it.each([
    ['exactly 3 days ago is not stale', '2026-12-11T14:10:00.000Z', false, false, 'Fed 3 days ago', 'Last fed Dec 11, 2026, 14:10 UTC'],
    ['3 days and a second ago is stale', '2026-12-11T14:09:59.000Z', false, true, 'Fed 3 days ago', 'Last fed Dec 11, 2026, 14:09 UTC'],
    ['9 days ago is stale', '2026-12-05T06:00:00.000Z', false, true, 'Fed 9 days ago', 'Last fed Dec 5, 2026, 06:00 UTC'],
    ['an hour ago with a connection that needs attention is stale', '2026-12-14T13:10:00.000Z', true, true, 'Fed 1 hour ago', 'Last fed Dec 14, 2026, 13:10 UTC. Its connection needs attention: Custodial Accounts › Connections.'],
  ])('%s', async (_t, at, attention, stale, text, title) => {
    const f = [{ custodialId: C1, lastFedAt: at, attention }];
    // POLY-226 CI fix: the words are made on the server, against the load's clock, so the page data carries no clock of its own
    expect(rowOf(await card(series, f), 'cash', C1).fed).toEqual({ at, stale, attention, text, title });
  });
});

describe('fedText (DESIGN 5.2: "Fed 16 hours ago", "Fed just now" under a minute, "Not fed yet")', () => {
  it.each([
    [null, 'Not fed yet'],
    ['2026-12-14T14:09:30.000Z', 'Fed just now'],
    ['2026-12-14T14:10:00.000Z', 'Fed just now'],
    ['2026-12-14T14:09:00.000Z', 'Fed 1 minute ago'],
    ['2026-12-14T13:12:00.000Z', 'Fed 58 minutes ago'],
    ['2026-12-14T13:10:00.000Z', 'Fed 1 hour ago'],
    ['2026-12-14T12:05:00.000Z', 'Fed 2 hours ago'],
    ['2026-12-13T22:10:00.000Z', 'Fed 16 hours ago'],
    ['2026-12-13T14:10:01.000Z', 'Fed 23 hours ago'],
    ['2026-12-13T14:10:00.000Z', 'Fed 1 day ago'],
    ['2026-12-12T14:10:00.000Z', 'Fed 2 days ago'],
    ['2026-12-05T06:00:00.000Z', 'Fed 9 days ago'],
  ])('%s -> %s', async (at, want) => {
    expect((await v()).fedText(at, NOW)).toBe(want);
  });
});

describe('fedTitle (DESIGN 5.2: the exact moment; the reason when the connection needs attention)', () => {
  it.each([
    ['2026-12-13T22:10:00.000Z', false, 'Last fed Dec 13, 2026, 22:10 UTC'],
    ['2026-12-05T06:00:00.000Z', true, 'Last fed Dec 5, 2026, 06:00 UTC. Its connection needs attention: Custodial Accounts › Connections.'],
    ['2027-01-01T00:00:59.000Z', false, 'Last fed Jan 1, 2027, 00:00 UTC'],
  ])('(%s, %s)', async (at, attention, want) => {
    expect((await v()).fedTitle(at, attention)).toBe(want);
  });
});

describe('sparkLabel (DESIGN 5.2: "Balance, Nov 14 to Dec 14: from $15,820.00 to $17,634.75")', () => {
  it('balance, as drawn for Bank Y checking', async () => {
    expect((await v()).sparkLabel(series['1m'][0]!.points, 'balance', '2026-11-14', '2026-12-14')).toBe('Balance, Nov 14 to Dec 14: from $15,820.00 to $17,634.75');
  });
  it('owed, as drawn for the Hardware store card (from $0.00)', async () => {
    expect((await v()).sparkLabel(series['1m'][4]!.points, 'owed', '2026-11-14', '2026-12-14')).toBe('Owed, Nov 14 to Dec 14: from $0.00 to $214.99');
  });
  it('the year shows on both dates when they differ in year (1 year range)', async () => {
    expect((await v()).sparkLabel(series['1y'][0]!.points, 'balance', '2025-12-14', '2026-12-14')).toBe('Balance, Dec 14, 2025 to Dec 14, 2026: from $9,000.00 to $17,634.75');
  });
  it('a negative balance reads with a minus sign', async () => {
    expect((await v()).sparkLabel(pts(['2026-11-14', '-5.5000'], ['2026-12-14', '10.0000']), 'balance', '2026-11-14', '2026-12-14')).toBe('Balance, Nov 14 to Dec 14: from −$5.50 to $10.00');
  });
});

/** Parse a polyline points attribute into numbers, whatever the separators. */
const coords = (s: string): number[][] => (s.trim() === '' ? [] : s.trim().split(/\s+/).map((p) => p.split(',').map(Number)));
const near = (got: number[][], want: number[][]) => {
  expect(got.length).toBe(want.length);
  got.forEach((p, i) => {
    expect(p[0]!, `x${i}`).toBeCloseTo(want[i]![0]!, 1);
    expect(p[1]!, `y${i}`).toBeCloseTo(want[i]![1]!, 1);
  });
};

describe('sparkPoints (DESIGN 5.2: 80x24, own min and max, flat at mid-height, fewer than two points draws nothing)', () => {
  it('two points: minimum at the bottom inset, maximum at the top', async () => {
    near(coords((await v()).sparkPoints(pts(['2026-11-14', '100.0000'], ['2026-12-14', '200.0000']), 80, 24)), [[0, 22], [80, 2]]);
  });
  it('a falling series runs top to bottom; x is spread evenly', async () => {
    near(coords((await v()).sparkPoints(pts(['a', '30.0000'], ['b', '20.0000'], ['c', '10.0000']), 80, 24)), [[0, 2], [40, 12], [80, 22]]);
  });
  it('a flat series sits at mid-height', async () => {
    near(coords((await v()).sparkPoints(pts(['a', '5.0000'], ['b', '5.0000'], ['c', '5.0000']), 80, 24)), [[0, 12], [40, 12], [80, 12]]);
  });
  it('the drawn Custodian X cash line: 21,200 to 18,504.98 in three steps (DESIGN #rows)', async () => {
    const p = pts(['1', '21200.0000'], ['2', '21200.0000'], ['3', '19900.0000'], ['4', '18504.9800']);
    const got = coords((await v()).sparkPoints(p, 80, 24));
    expect(got[0]![1]).toBeCloseTo(2, 1);
    expect(got[3]![1]).toBeCloseTo(22, 1);
    expect(got[2]![1]!).toBeGreaterThan(2);
    expect(got[2]![1]!).toBeLessThan(22);
  });
  it('amounts are compared exactly as decimals: 0.0001 apart is not flat', async () => {
    near(coords((await v()).sparkPoints(pts(['a', '1000000000.0000'], ['b', '1000000000.0001']), 80, 24)), [[0, 22], [80, 2]]);
  });
  it('one point or none: the empty string', async () => {
    const { sparkPoints } = await v();
    expect(sparkPoints(pts(['a', '5.0000']), 80, 24)).toBe('');
    expect(sparkPoints([], 80, 24)).toBe('');
  });
});
