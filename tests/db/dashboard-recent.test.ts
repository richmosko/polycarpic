// POLY-63 criteria 6 and 9: recentActivity through @poly/posting as each member. Contract: process/cairn/reviews/POLY-63/contract.md
// (reads-seam.md @ 9c877cbf plus qa's pins; `total` is admitted as a key and left unpinned until ux-designer rules). The order, ids, dates,
// journal numbers and amounts are compared with Transactions' own Posted list (reviewList) for the same entity; category paths with the
// ledger's entryAccounts paths. Nothing is taken from the build.
//
// Fixture (one fedWorld, its own Trust), newest first:
//   2026-01-25  hand entry "Reimbursement": groceries 15.00 / wages 15.00        (manual, no custodial line)
//   2026-01-20  transfer checking -> savings 30.00: two bank rows, one entry      (imported, no manager line)
//   2026-01-12  "Grocer" -84.20 split: groceries 60.00, fuel 24.20                (imported)
//   2026-01-05  "Payroll" +1000.00 to wages                                       (imported)
//   2025-12-01..06  six "Older n" -1.00 rows to groceries                          (imported; they push the total past the default limit)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedWorld, plantRange } from './helpers/feeds';
import { line, posted } from './helpers/manual';
import { asUser, categoryOf, custodialOf, handPost, providerAccountOf, raw, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let w: World;
let fuel: string;
const made: Record<string, string> = {};
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  fuel = await categoryOf(db, w.e, w.owner.handle, 'living_expense', 'Fuel', 'not_deductible');
  const sav = await custodialOf(db, w.e, w.owner.handle, 'savings', 'Bank Q');
  plantRange(db, w, { custodial: sav.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
  const savAcct = providerAccountOf(db, w.e, w.connection, sav.custodial, 'qa-sav-063');
  for (let i = 1; i <= 6; i++) {
    const r = raw(w, { amount: '-1.00', date: `2025-12-0${i}`, payee: `Older ${'abcdef'[i - 1]}` });
    await handPost(w, w.manager, [r], [{ account: w.cash, amount: '-1.00' }, { account: w.expenses, amount: '1.00' }]);
  }
  const pay = raw(w, { amount: '1000.00', date: '2026-01-05', payee: 'Payroll' });
  await handPost(w, w.manager, [pay], [{ account: w.cash, amount: '1000.00' }, { account: w.income, amount: '-1000.00' }]);
  const split = raw(w, { amount: '-84.20', date: '2026-01-12', payee: 'Grocer' });
  await handPost(w, w.manager, [split], [{ account: w.cash, amount: '-84.20' }, { account: w.expenses, amount: '60.00' }, { account: fuel, amount: '24.20' }]);
  const out = raw(w, { amount: '-30.00', date: '2026-01-20', payee: 'Transfer out' });
  const into = raw(w, { amount: '30.00', date: '2026-01-20', payee: 'Transfer in', providerAccount: savAcct });
  await handPost(w, w.manager, [out, into], [{ account: w.cash, amount: '-30.00' }, { account: sav.account!, amount: '30.00' }]);
  const hand = await posted(w, [line(w.expenses, 'debit', '15.00'), line(w.income, 'credit', '15.00')], { date: '2026-01-25', description: 'Reimbursement' });
  Object.assign(made, { pay: pay.id, split: split.id, out: out.id, into: into.id, hand: hand.entryId });
});
afterAll(() => disconnect());

type As = 'owner' | 'manager' | 'viewer' | 'outsider';
const P = async (): Promise<any> => (await import('../../packages/posting/src/index.ts')) as any;
const recent = async (as: As, limit?: unknown): Promise<any[]> => {
  const { recentActivity } = await P();
  return asUser(w[as], (_q, tx) => (limit === undefined ? recentActivity(tx, w.e) : recentActivity(tx, w.e, limit)));
};
/** The oracle: Transactions' Posted list for the same member, projected to the fields the contract says come from it. */
const postedList = async (as: As): Promise<any[]> => {
  const { reviewList } = await P();
  const r = await asUser(w[as], (_q, tx) => reviewList(tx, w.e));
  return r.posted.map((x: any) => ({
    kind: x.kind,
    id: x.kind === 'imported' ? x.rawTransactionId : x.entryId,
    entryId: x.entryId,
    postedDate: x.postedDate,
    journalNumber: x.journalNumber,
    label: x.kind === 'imported' ? x.payee : x.description,
    amount: x.kind === 'imported' ? x.amount : x.signedAmount,
  }));
};
const pick = (r: any) => ({ kind: r.kind, id: r.id, entryId: r.entryId, postedDate: r.postedDate, journalNumber: r.journalNumber, label: r.label, amount: r.amount });
const paths = async (): Promise<Map<string, string>> => {
  const { entryAccounts } = (await import('../../packages/ledger/src/index.ts')) as any;
  return new Map((await asUser(w.manager, (_q, tx) => entryAccounts(tx, w.e))).map((a: any) => [a.id, a.path]));
};

describe('recentActivity (criterion 6): the latest posted transactions, newest first', () => {
  it('RECENT_DEFAULT is 10 and RECENT_MAX is 50', async () => {
    const { RECENT_DEFAULT, RECENT_MAX } = await P();
    expect([RECENT_DEFAULT, RECENT_MAX]).toEqual([10, 50]);
  });
  it('rows carry the nine contract keys plus total, and nothing else', async () => {
    for (const r of await recent('manager')) {
      expect(Object.keys(r).sort()).toEqual(['amount', 'categories', 'currency', 'entryId', 'id', 'journalNumber', 'kind', 'label', 'postedDate', 'total']);
    }
  });
  it('the default limit is 10: the first ten rows of the Posted list, in its order, with its ids, dates, numbers, labels and amounts', async () => {
    const r = await recent('manager');
    const oracle = await postedList('manager');
    expect(oracle.length, 'the fixture has more rows than the default').toBe(11);
    expect(r.map(pick)).toEqual(oracle.slice(0, 10));
  });
  it('newest first, with the fixture\'s own rows on top: hand entry, the transfer\'s two rows, the split, the payroll', async () => {
    const r = await recent('manager', 5);
    expect(r.map((x) => [x.kind, x.id, x.postedDate, x.label])).toEqual([
      ['manual', made.hand, '2026-01-25', 'Reimbursement'],
      ['imported', made.into, '2026-01-20', 'Transfer in'],
      ['imported', made.out, '2026-01-20', 'Transfer out'],
      ['imported', made.split, '2026-01-12', 'Grocer'],
      ['imported', made.pay, '2026-01-05', 'Payroll'],
    ]);
    expect(r[1].entryId, 'the transfer is one entry').toBe(r[2].entryId);
  });
  it('categories: the paths of the non-custodial lines in line order; [] for a transfer', async () => {
    const p = await paths();
    const by = new Map((await recent('manager', 5)).map((x) => [x.id, x.categories]));
    expect(by.get(made.pay)).toEqual([p.get(w.income)]);
    expect(by.get(made.split)).toEqual([p.get(w.expenses), p.get(fuel)]);
    expect(by.get(made.out)).toEqual([]);
    expect(by.get(made.into)).toEqual([]);
    expect(by.get(made.hand)).toEqual([p.get(w.expenses), p.get(w.income)]);
    expect(p.get(fuel)).toMatch(/ › Fuel$/);
  });
  it('amounts: the bank row\'s signed amount at 2 places; a hand entry with no custodial line is null; currency USD', async () => {
    const by = new Map((await recent('manager', 5)).map((x) => [x.id, x]));
    expect([made.pay, made.split, made.out, made.into, made.hand].map((id) => by.get(id).amount)).toEqual(['1000.00', '-84.20', '-30.00', '30.00', null]);
    for (const x of by.values()) expect(x.currency).toBe('USD');
  });
  it.each([[1], [3], [11], [50]])('limit %i cuts the Posted list at that many rows', async (n) => {
    const oracle = await postedList('manager');
    expect((await recent('manager', n)).map(pick)).toEqual(oracle.slice(0, n));
  });
  it.each([[0], [51], [1.5], [-1], [Number.NaN], ['3'], [null]])('limit %j -> LedgerInputError bad_limit', async (n) => {
    const { LedgerInputError } = (await import('../../packages/ledger/src/index.ts')) as any;
    const err = await recent('manager', n).then(() => null, (x: unknown) => x);
    expect(err).toBeInstanceOf(LedgerInputError);
    expect((err as any).code).toBe('bad_limit');
  });
});

describe('seats (criterion 9)', () => {
  it('owner and viewer read the same rows as the manager', async () => {
    const m = await recent('manager', 50);
    expect(await recent('viewer', 50)).toEqual(m);
    expect(await recent('owner', 50)).toEqual(m);
  });
  it('no actor reaches a viewer: no member name, no user id, no actor key anywhere', async () => {
    const text = JSON.stringify(await recent('viewer', 50));
    for (const u of [w.owner, w.manager, w.viewer]) {
      expect(text).not.toContain(u.id);
      expect(text).not.toContain(u.name);
    }
    expect(text).not.toMatch(/actor|postedBy|user/i);
  });
  it('a user with no seat reads [], never an error', async () => {
    expect(await recent('outsider')).toEqual([]);
  });
});
