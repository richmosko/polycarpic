// POLY-63 criteria 2, 3 and 9: the dashboard's reads, through @poly/ledger as each member. Contract: process/cairn/reviews/POLY-63/contract.md
// (reads-seam.md @ 9c877cbf plus qa's pins). Every expected figure is worked out here from the fixture, or read by direct SQL as superuser;
// nothing is taken from the build.
//
// Fixture (one fedWorld, its own Trust and four users): the world's checking account and a credit card, both inside a range from 2000-01-01.
//   2026-01-05  checking  +1000.00  wages
//   2026-01-12  card        -12.00  groceries (owed 12.00)
//   2026-02-11  checking    -84.20  groceries
//   2026-03-20  checking    +50.00  wages     (after every asOf below but the last)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedWorld, plantRange } from './helpers/feeds';
import { custodialOf, handPost, one, providerAccountOf, raw, asUser, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';
import { otherEntityOf, type Other } from './helpers/dashboard';

let db: string;
let w: World;
let card: string;
let o: Other;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  const c = await custodialOf(db, w.e, w.owner.handle, 'credit_card', 'Card Co');
  card = c.account!;
  plantRange(db, w, { custodial: c.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
  const cardAcct = providerAccountOf(db, w.e, w.connection, c.custodial, 'qa-card-063');
  const wages = raw(w, { amount: '1000.00', date: '2026-01-05', payee: 'Payroll' });
  await handPost(w, w.manager, [wages], [{ account: w.cash, amount: '1000.00' }, { account: w.income, amount: '-1000.00' }]);
  const cardRow = raw(w, { amount: '-12.00', date: '2026-01-12', payee: 'Corner Market', providerAccount: cardAcct });
  await handPost(w, w.manager, [cardRow], [{ account: card, amount: '-12.00' }, { account: w.expenses, amount: '12.00' }]);
  const groceries = raw(w, { amount: '-84.20', date: '2026-02-11', payee: 'Grocer' });
  await handPost(w, w.manager, [groceries], [{ account: w.cash, amount: '-84.20' }, { account: w.expenses, amount: '84.20' }]);
  const later = raw(w, { amount: '50.00', date: '2026-03-20', payee: 'Payroll' });
  await handPost(w, w.manager, [later], [{ account: w.cash, amount: '50.00' }, { account: w.income, amount: '-50.00' }]);
  // seceng F1: w's members also hold X (helpers/dashboard.ts), so only the read's own entity filter keeps X off w's figures.
  o = await otherEntityOf(db, w);
});
afterAll(() => disconnect());

const ledger = async (): Promise<any> => (await import('../../packages/ledger/src/index.ts')) as any;
const read = async (as: 'owner' | 'manager' | 'viewer' | 'outsider', asOf: string, e = w.e): Promise<any> => {
  const { netWorth } = await ledger();
  return asUser(w[as], (_q, tx) => netWorth(tx, e, asOf));
};
/** The oracle: the signed sum of every asset and liability line dated on or before asOf, by direct SQL as superuser. */
const sqlSum = (asOf: string): string =>
  one(db, `SELECT coalesce(sum(l.base_amount), 0)::numeric(24,4)::text FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id
    JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entity_id = '${w.e}' AND a.class IN ('asset', 'liability') AND e.posting_date <= DATE '${asOf}'`);
const D4 = /^-?\d+\.\d{4}$/;

describe('netWorth (criterion 2): book value of posted entries dated on or before asOf, equal to the ledger sum', () => {
  it('has the exact shape and keys, every amount at 4 places', async () => {
    const r = await read('manager', '2026-03-10');
    expect(Object.keys(r).sort()).toEqual(['change', 'current', 'firstPostingDate', 'monthAgo', 'percent']);
    for (const at of [r.current, r.monthAgo]) {
      expect(Object.keys(at).sort()).toEqual(['asOf', 'assets', 'liabilities', 'netWorth']);
      for (const k of ['assets', 'liabilities', 'netWorth']) expect(at[k], k).toMatch(D4);
    }
    expect(r.change).toMatch(D4);
  });
  it('figures at 2026-03-10: assets 915.80, owed 12.00, net 903.80, equal to the SQL sum; the 2026-03-20 entry is not counted', async () => {
    const r = await read('manager', '2026-03-10');
    expect(r.current).toEqual({ asOf: '2026-03-10', assets: '915.8000', liabilities: '12.0000', netWorth: '903.8000' });
    expect(r.current.netWorth).toBe(sqlSum('2026-03-10'));
  });
  it('an entry dated on asOf counts (<=, UTC dates): at 2026-03-20 the net is 953.80', async () => {
    const r = await read('manager', '2026-03-20');
    expect(r.current.netWorth).toBe('953.8000');
    expect(r.current.netWorth).toBe(sqlSum('2026-03-20'));
  });
});

describe('the 1-month pair (criterion 3)', () => {
  it('at 2026-03-10 the month-ago read is 2026-02-10 (988.00), change -84.20, percent -8.52', async () => {
    const r = await read('manager', '2026-03-10');
    expect(r.monthAgo).toEqual({ asOf: '2026-02-10', assets: '1000.0000', liabilities: '12.0000', netWorth: '988.0000' });
    expect(r.monthAgo.netWorth).toBe(sqlSum('2026-02-10'));
    expect(r.change).toBe('-84.2000');
    expect(r.percent).toBe('-8.52');
  });
  it('the percent is null when the month-ago figure is 0 (2026-01-20 against 2025-12-20), and the change is the whole figure', async () => {
    const r = await read('manager', '2026-01-20');
    expect(r.monthAgo).toEqual({ asOf: '2025-12-20', assets: '0.0000', liabilities: '0.0000', netWorth: '0.0000' });
    expect(r.change).toBe('988.0000');
    expect(r.percent).toBeNull();
  });
  it('a month back clamps to the month end: 2026-03-31 -> 2026-02-28, 2026-12-31 -> 2026-11-30, 2024-03-31 -> 2024-02-29, 2026-01-15 -> 2025-12-15', async () => {
    for (const [asOf, back] of [['2026-03-31', '2026-02-28'], ['2026-12-31', '2026-11-30'], ['2024-03-31', '2024-02-29'], ['2026-01-15', '2025-12-15']] as const) {
      expect((await read('manager', asOf)).monthAgo.asOf, asOf).toBe(back);
    }
  });
});

describe('firstPostingDate (reads-seam @ e34fa86a; DESIGN §5.2 hides the chart before the first posted entry)', () => {
  it('is the earliest posting date, whatever asOf: before it, on it, and after every entry', async () => {
    for (const asOf of ['2025-12-20', '2026-01-05', '2026-03-10', '2026-12-31']) expect((await read('manager', asOf)).firstPostingDate, asOf).toBe('2026-01-05');
  });
  it('is null for a user with no seat (no entry is visible)', async () => {
    expect((await read('outsider', '2026-03-10')).firstPostingDate).toBeNull();
  });
});

describe('seats (criterion 9)', () => {
  it('owner, manager and viewer read the same figures', async () => {
    const m = await read('manager', '2026-03-10');
    expect(await read('viewer', '2026-03-10')).toEqual(m);
    expect(await read('owner', '2026-03-10')).toEqual(m);
  });
  it('a user with no seat on the entity reads zeros, never an error and never its figures (row-level security)', async () => {
    const r = await read('outsider', '2026-03-10');
    expect(r.current).toEqual({ asOf: '2026-03-10', assets: '0.0000', liabilities: '0.0000', netWorth: '0.0000' });
    expect(r.change).toBe('0.0000');
    expect(r.percent).toBeNull();
    expect(r.firstPostingDate).toBeNull();
  });
});

describe('F1 (seceng): a member of two entities reads only the one asked for', () => {
  it('w\'s figures and first posting date are w\'s alone, for every member, though each also holds X', async () => {
    for (const who of ['owner', 'manager', 'viewer'] as const) {
      const r = await read(who, '2026-03-10');
      expect(r.current, who).toEqual({ asOf: '2026-03-10', assets: '915.8000', liabilities: '12.0000', netWorth: '903.8000' });
      expect(r.firstPostingDate, `${who}: X's entry of 2025-12-01 is not w's`).toBe('2026-01-05');
    }
  });
  it('the control: the same member reading X gets X\'s figures (the seat is live, so the case above can fail)', async () => {
    const r = await read('manager', '2026-03-10', o.x.e);
    expect(r.current).toEqual({ asOf: '2026-03-10', assets: '5567.8900', liabilities: '77.7700', netWorth: '5490.1200' });
    expect(r.firstPostingDate).toBe('2025-12-01');
  });
});

describe('refusals: a bad id or date throws LedgerInputError with its code, before a statement is sent', () => {
  it.each([
    ['not-a-uuid', '2026-03-10', 'bad_id'],
    ['00000000-0000-0000-0000-000000000000', '2026-02-30', 'bad_date'],
    ['00000000-0000-0000-0000-000000000000', '10/03/2026', 'bad_date'],
  ])('netWorth(%s, %s) -> %s', async (e, asOf, code) => {
    const { netWorth, LedgerInputError } = await ledger();
    const err = await asUser(w.manager, (_q, tx) => netWorth(tx, e, asOf)).then(() => null, (x: unknown) => x);
    expect(err).toBeInstanceOf(LedgerInputError);
    expect((err as any).code).toBe(code);
  });
});
