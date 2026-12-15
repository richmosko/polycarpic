// POLY-63 criteria 3, 4, 5 and 9: netWorthSeries, balanceSheet and accountGroups through @poly/ledger as each member. Contract:
// process/cairn/reviews/POLY-63/contract.md (reads-seam.md @ 9c877cbf plus qa's pins). Expected figures are worked out here from the fixture;
// the per-point oracle is netWorth (green at 4a06f88e, itself checked against direct SQL in dashboard-reads).
//
// Fixture (one fedWorld, its own Trust): checking "checking Bank Y", brokerage "brokerage Broker Z" (cash + marketable sub-accounts),
// an empty savings "savings Bank Q", a credit card, a hand-made Boat asset (1450) and Boat loan (2450). Every locked account sits in a range
// from 2000-01-01.
//   2025-06-15  checking       +1000.00  wages                     (import)
//   2026-01-10  brokerage cash  +500.00  wages                     (import)
//   2026-02-05  marketable      +300.00  against wages             (hand, guards off: no hand marker admits a securities line, POLY-216)
//   2026-02-20  card             -40.00  groceries (owed 40.00)    (import)
//   2026-03-01  Boat           +5000.00  against wages             (hand entry)
//   2026-03-05  Boat loan      +3000.00 owed, against groceries    (hand entry)
//   2026-03-07  "store card"     +25.00 owed, against groceries    (hand entry; the account made through the account route under Credit cards)
// At 2026-03-10: assets 6800.00 (cash 1500 = 1000 + 500, marketable 300, Boat 5000), owed 3065.00 (cards 40 + 25, loan 3000), net 3735.00.
// (The buy was first an import touching the brokerage's marketable leg; the database refuses an import entry on a custodial account its
// bank rows do not touch, so the marketable balance is a hand line.)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedWorld, plantRange } from './helpers/feeds';
import { HAND_GUARDS_OFF, HAND_GUARDS_ON } from './helpers/hand-guards';
import { pair, posted } from './helpers/manual';
import { must } from './helpers/sql';
import { asUser, custodialOf, handPost, one, providerAccountOf, raw, type World } from './helpers/posting';
import { api, connect, disconnect } from './helpers/web-api';
import { otherEntityOf, type Other } from './helpers/dashboard';

let db: string;
let w: World;
const ids: Record<string, string> = {};
let o: Other;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  const brk = await custodialOf(db, w.e, w.owner.handle, 'brokerage', 'Broker Z');
  const sav = await custodialOf(db, w.e, w.owner.handle, 'savings', 'Bank Q');
  const card = await custodialOf(db, w.e, w.owner.handle, 'credit_card', 'Card Co');
  const card2 = await custodialOf(db, w.e, w.owner.handle, 'credit_card', 'Card Two');
  for (const c of [brk, sav, card, card2]) plantRange(db, w, { custodial: c.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
  const { subAccountFor } = (await import('../../packages/ledger/src/index.ts')) as any;
  const marketable: string = await asUser(w.owner, (_q, tx) => subAccountFor(tx, brk.custodial, 'marketable'));
  const mk = (rootKey: string, number: string, name: string, cls: string, side: string): string =>
    one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '${number}', '${name}', '${cls}', '${side}', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${rootKey}' RETURNING id`);
  const boat = mk('assets', '1450', 'Boat', 'asset', 'debit');
  const loan = mk('liabilities', '2450', 'Boat loan', 'liability', 'credit');
  Object.assign(ids, { checking: w.custodial, brokerage: brk.custodial, savings: sav.custodial, card: card.custodial, card2: card2.custodial });

  const brkAcct = providerAccountOf(db, w.e, w.connection, brk.custodial, 'qa-brk-063');
  const cardAcct = providerAccountOf(db, w.e, w.connection, card.custodial, 'qa-card-063s');
  const r1 = raw(w, { amount: '1000.00', date: '2025-06-15', payee: 'Payroll' });
  await handPost(w, w.manager, [r1], [{ account: w.cash, amount: '1000.00' }, { account: w.income, amount: '-1000.00' }]);
  const r2 = raw(w, { amount: '500.00', date: '2026-01-10', payee: 'Payroll', providerAccount: brkAcct });
  await handPost(w, w.manager, [r2], [{ account: brk.account!, amount: '500.00' }, { account: w.income, amount: '-500.00' }]);
  const r4 = raw(w, { amount: '-40.00', date: '2026-02-20', payee: 'Corner Market', providerAccount: cardAcct });
  await handPost(w, w.manager, [r4], [{ account: card.account!, amount: '-40.00' }, { account: w.expenses, amount: '40.00' }]);
  await posted(w, pair(boat, w.income, '5000.00'), { date: '2026-03-01', description: 'Boat bought' });
  await posted(w, pair(w.expenses, loan, '3000.00'), { date: '2026-03-05', description: 'Boat loan drawn' });
  // the store card is made and owed the way a manager does it: the account route under Credit cards, then a hand entry with the guards on
  const made = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'credit_cards'`), name: 'store card' } });
  expect(made.status, made.text).toBe(201);
  const store: string = made.body.id;
  ids.store = store;
  await posted(w, pair(w.expenses, store, '25.00'), { date: '2026-03-07', description: 'Store card purchase' });
  const { postEntry } = await L();
  const hand = (date: string, debitAcct: string, creditAcct: string, amount: string) =>
    asUser(w.manager, (_q, tx) => postEntry(tx, { entityId: w.e, postingDate: date, description: 'qa hand', sourceRef: 'manual', lines: [
      { accountId: debitAcct, currency: 'USD', nativeAmount: amount, baseAmount: amount },
      { accountId: creditAcct, currency: 'USD', nativeAmount: `-${amount}`, baseAmount: `-${amount}` }] }));
  must(HAND_GUARDS_OFF, db);
  try {
    await hand('2026-02-05', marketable, w.income, '300.00');
  } finally {
    must(HAND_GUARDS_ON, db);
  }
  // seceng F1: w's members also hold X (helpers/dashboard.ts), so only the read's own entity filter keeps X off w's figures.
  o = await otherEntityOf(db, w);
});
afterAll(() => disconnect());

type As = 'owner' | 'manager' | 'viewer' | 'outsider';
const L = async (): Promise<any> => (await import('../../packages/ledger/src/index.ts')) as any;
const call = async (as: As, fn: string, ...args: unknown[]): Promise<any> => {
  const l = await L();
  return asUser(w[as], (_q, tx) => l[fn](tx, w.e, ...args));
};
const D4 = /^-?\d+\.\d{4}$/;

describe('netWorthSeries (criterion 3): the 1 month and 1 year tabs', () => {
  it("'1m' at 2026-03-10: every day 2026-02-10..2026-03-10, both ends, oldest first (29 points)", async () => {
    const s = await call('manager', 'netWorthSeries', '2026-03-10', '1m');
    expect(s.length).toBe(29);
    expect(s[0].date).toBe('2026-02-10');
    expect(s.at(-1).date).toBe('2026-03-10');
    for (let i = 1; i < s.length; i++) expect(Date.parse(s[i].date) - Date.parse(s[i - 1].date), s[i].date).toBe(86_400_000);
    for (const p of s) expect(Object.keys(p).sort()).toEqual(['date', 'netWorth']);
  });
  it("'1m' values: 1800 until the card on 02-20, 1760, 6760 from 03-01, 3760 from 03-05, 3735 from 03-07", async () => {
    const s: { date: string; netWorth: string }[] = await call('manager', 'netWorthSeries', '2026-03-10', '1m');
    const at = (d: string) => s.find((p) => p.date === d)!.netWorth;
    expect([at('2026-02-10'), at('2026-02-19'), at('2026-02-20'), at('2026-02-28'), at('2026-03-01'), at('2026-03-04'), at('2026-03-05'), at('2026-03-06'), at('2026-03-07'), at('2026-03-10')])
      .toEqual(['1800.0000', '1800.0000', '1760.0000', '1760.0000', '6760.0000', '6760.0000', '3760.0000', '3760.0000', '3735.0000', '3735.0000']);
  });
  it('every point equals netWorth at that date (current.netWorth)', async () => {
    const s: { date: string; netWorth: string }[] = await call('manager', 'netWorthSeries', '2026-03-10', '1m');
    for (const p of s) expect(p.netWorth, p.date).toBe((await call('manager', 'netWorth', p.date)).current.netWorth);
  });
  it("'1y' at 2026-03-10: 13 points, asOf minus 12..0 months, with the figures of each month", async () => {
    const s: { date: string; netWorth: string }[] = await call('manager', 'netWorthSeries', '2026-03-10', '1y');
    expect(s.map((p) => p.date)).toEqual(['2025-03-10', '2025-04-10', '2025-05-10', '2025-06-10', '2025-07-10', '2025-08-10', '2025-09-10', '2025-10-10', '2025-11-10', '2025-12-10', '2026-01-10', '2026-02-10', '2026-03-10']);
    expect(s.map((p) => p.netWorth)).toEqual(['0.0000', '0.0000', '0.0000', '0.0000', '1000.0000', '1000.0000', '1000.0000', '1000.0000', '1000.0000', '1000.0000', '1500.0000', '1800.0000', '3735.0000']);
  });
  it("'1y' at 2026-03-31 clamps each step on its own: 2025-04-30, 2025-06-30, 2025-09-30, 2025-11-30, 2026-02-28", async () => {
    const s: { date: string }[] = await call('manager', 'netWorthSeries', '2026-03-31', '1y');
    expect(s.map((p) => p.date)).toEqual(['2025-03-31', '2025-04-30', '2025-05-31', '2025-06-30', '2025-07-31', '2025-08-31', '2025-09-30', '2025-10-31', '2025-11-30', '2025-12-31', '2026-01-31', '2026-02-28', '2026-03-31']);
  });
  it("'1m' at 2026-03-31 starts at 2026-02-28 (32 points); at 2024-03-31 at 2024-02-29 (32 points)", async () => {
    const a = await call('manager', 'netWorthSeries', '2026-03-31', '1m');
    expect([a[0].date, a.length]).toEqual(['2026-02-28', 32]);
    const b = await call('manager', 'netWorthSeries', '2024-03-31', '1m');
    expect([b[0].date, b.length]).toEqual(['2024-02-29', 32]);
  });
  it.each([['1w'], ['1M'], [''], [undefined]])('range %j -> LedgerInputError bad_range', async (range) => {
    const { LedgerInputError } = await L();
    const err = await call('manager', 'netWorthSeries', '2026-03-10', range).then(() => null, (x: unknown) => x);
    expect(err).toBeInstanceOf(LedgerInputError);
    expect((err as any).code).toBe('bad_range');
  });
});

describe('balanceSheet (criterion 5): asset and liability groups from the same read', () => {
  const rows = (gs: any[]) => gs.map((g) => [g.number, g.name, g.book]);
  it('every direct child of the Assets root, zero ones included, in number order, each its subtree sum', async () => {
    const b = await call('manager', 'balanceSheet', '2026-03-10');
    expect(Object.keys(b).sort()).toEqual(['assets', 'liabilities']);
    expect(rows(b.assets)).toEqual([
      ['1100', 'Cash and cash equivalents', '1500.0000'],
      ['1200', 'Fixed income securities', '0.0000'],
      ['1300', 'Marketable securities', '300.0000'],
      ['1400', 'Alternative investment assets', '0.0000'],
      ['1450', 'Boat', '5000.0000'],
      ['1500', 'Cash in Transit', '0.0000'],
      ['1900', 'Suspense', '0.0000'],
    ]);
  });
  it('liabilities are owed positive: Credit cards 65.00 (the card 40 + the hand-added store card 25), Boat loan 3000.00', async () => {
    const b = await call('manager', 'balanceSheet', '2026-03-10');
    expect(rows(b.liabilities)).toEqual([['2100', 'Credit cards', '65.0000'], ['2450', 'Boat loan', '3000.0000']]);
  });
  it('each group has the exact keys; nature and systemKey are the account\'s own', async () => {
    const b = await call('manager', 'balanceSheet', '2026-03-10');
    for (const g of [...b.assets, ...b.liabilities]) {
      expect(Object.keys(g).sort()).toEqual(['accountId', 'book', 'name', 'nature', 'number', 'systemKey']);
      expect(g.book).toMatch(D4);
    }
    const by = new Map(b.assets.map((g: any) => [g.number, g]));
    expect([(by.get('1100') as any).nature, (by.get('1100') as any).systemKey]).toEqual(['cash', 'cash']);
    expect([(by.get('1450') as any).nature, (by.get('1450') as any).systemKey]).toEqual([null, null]);
  });
  it('the sums tie to netWorth: assets 6800.00, liabilities 3065.00, net 3735.00', async () => {
    const b = await call('manager', 'balanceSheet', '2026-03-10');
    const n = await call('manager', 'netWorth', '2026-03-10');
    const sum = (gs: any[]) => (gs.reduce((a, g) => a + BigInt(g.book.replace('.', '')), 0n));
    expect(n.current).toEqual({ asOf: '2026-03-10', assets: '6800.0000', liabilities: '3065.0000', netWorth: '3735.0000' });
    expect(sum(b.assets)).toBe(BigInt(n.current.assets.replace('.', '')));
    expect(sum(b.liabilities)).toBe(BigInt(n.current.liabilities.replace('.', '')));
  });
  it('dates count: at 2026-02-28 the Boat and its loan are 0.0000 and still listed', async () => {
    const b = await call('manager', 'balanceSheet', '2026-02-28');
    expect(b.assets.find((g: any) => g.number === '1450').book).toBe('0.0000');
    expect(rows(b.liabilities)).toEqual([['2100', 'Credit cards', '40.0000'], ['2450', 'Boat loan', '0.0000']]);
  });
});

describe('accountGroups (criterion 4): custodial accounts by nature class, at book, no price', () => {
  const view = (gs: any[]) => gs.map((g) => [g.nature, g.book, g.accounts.map((a: any) => [a.name, a.book])]);
  it('four groups in nature order; the brokerage in cash and marketable with each book; the empty savings once, in cash, last; no card', async () => {
    const g = await call('manager', 'accountGroups', '2026-03-10');
    expect(view(g)).toEqual([
      ['cash', '1500.0000', [['checking Bank Y', '1000.0000'], ['brokerage Broker Z', '500.0000'], ['savings Bank Q', '0.0000']]],
      ['fixed_income', '0.0000', []],
      ['marketable', '300.0000', [['brokerage Broker Z', '300.0000']]],
      ['alternative', '0.0000', []],
    ]);
  });
  it('rows carry name, institution, type and book, and no market value or price field', async () => {
    const g = await call('manager', 'accountGroups', '2026-03-10');
    expect(Object.keys(g[0]).sort()).toEqual(['accounts', 'book', 'nature']);
    const all = g.flatMap((x: any) => x.accounts);
    for (const a of all) expect(Object.keys(a).sort()).toEqual(['accountType', 'book', 'custodialId', 'institution', 'name']);
    const brk = all.find((a: any) => a.custodialId === ids.brokerage);
    expect([brk.institution, brk.accountType]).toEqual(['Broker Z', 'brokerage']);
    expect(all.some((a: any) => a.custodialId === ids.card), 'a credit card is in no nature group').toBe(false);
  });
  it('group book equals natureTotals for that class', async () => {
    const g = await call('manager', 'accountGroups', '2026-03-10');
    const t = await call('manager', 'natureTotals', '2026-03-10');
    expect(g.map((x: any) => [x.nature, x.book])).toEqual(t.map((x: any) => [x.nature, x.book]));
  });
  it('at 2026-01-31 the brokerage holds only cash (500.00): listed in cash, not in marketable (its marketable account exists, book zero)', async () => {
    const g = await call('manager', 'accountGroups', '2026-01-31');
    expect(view(g)).toEqual([
      ['cash', '1500.0000', [['checking Bank Y', '1000.0000'], ['brokerage Broker Z', '500.0000'], ['savings Bank Q', '0.0000']]],
      ['fixed_income', '0.0000', []],
      ['marketable', '0.0000', []],
      ['alternative', '0.0000', []],
    ]);
  });
});

describe('liabilityAccounts (contract pin 9; DESIGN §5.2 @ be1c0a3d, Credit cards group): every account under Credit cards, owed positive', () => {
  const row = (a: any) => [a.accountId === ids.store ? 'store' : a.custodialId === ids.card ? 'card' : a.custodialId === ids.card2 ? 'card2' : a.accountId, a.name, a.institution, a.accountType, a.owed];
  it('the two cards and the hand-added store card, the one owing nothing included, owed descending; exact keys', async () => {
    const l = await call('manager', 'liabilityAccounts', '2026-03-10');
    expect(l.map(row)).toEqual([
      ['card', 'credit_card Card Co', 'Card Co', 'credit_card', '40.0000'],
      ['store', 'store card', null, null, '25.0000'],
      ['card2', 'credit_card Card Two', 'Card Two', 'credit_card', '0.0000'],
    ]);
    for (const a of l) expect(Object.keys(a).sort()).toEqual(['accountId', 'accountType', 'custodialId', 'institution', 'name', 'owed']);
    expect(l.find((a: any) => a.accountId === ids.store).custodialId, 'a hand-added row has no custodial account').toBeNull();
    for (const a of l.filter((x: any) => x.accountId !== ids.store)) expect(one(db, `SELECT custodial_account_id FROM public.ledger_account WHERE id = '${a.accountId}'`), 'a card row carries its ledger account').toBe(a.custodialId);
  });
  it('before anything was owed (2026-02-19) all three read 0.0000 and the order falls to name', async () => {
    const l = await call('manager', 'liabilityAccounts', '2026-02-19');
    expect(l.map((a: any) => [a.name, a.owed])).toEqual([['credit_card Card Co', '0.0000'], ['credit_card Card Two', '0.0000'], ['store card', '0.0000']]);
  });
  it('the owed sum equals balanceSheet\'s Credit cards group, at both dates', async () => {
    for (const d of ['2026-03-10', '2026-02-28']) {
      const l = await call('manager', 'liabilityAccounts', d);
      const b = await call('manager', 'balanceSheet', d);
      const sum = l.reduce((a: bigint, x: any) => a + BigInt(x.owed.replace('.', '')), 0n);
      expect(sum, d).toBe(BigInt(b.liabilities.find((g: any) => g.systemKey === 'credit_cards').book.replace('.', '')));
    }
  });
  it('no other liability is listed: the Boat loan (2450) is not under Credit cards', async () => {
    const l = await call('manager', 'liabilityAccounts', '2026-03-10');
    expect(l.some((a: any) => a.name === 'Boat loan')).toBe(false);
  });
});

describe('F1 (seceng): a member of two entities reads only the one asked for', () => {
  const READS = [['netWorthSeries', ['2026-03-10', '1y']], ['netWorthSeries', ['2026-03-10', '1m']], ['balanceSheet', ['2026-03-10']], ['accountGroups', ['2026-03-10']], ['liabilityAccounts', ['2026-03-10']]] as const;
  it('no read of w carries an X account, figure or name, for any member (the exact pins above hold the figures)', async () => {
    for (const who of ['owner', 'manager', 'viewer'] as const) for (const [fn, args] of READS) {
      const text = JSON.stringify(await call(who, fn, ...args));
      for (const leak of ['XOTHER', o.card, o.savings, '5555.55', '77.77', ...o.accounts]) expect(text, `${who} ${fn} ${leak}`).not.toContain(leak);
    }
    expect((await call('manager', 'netWorthSeries', '2026-03-10', '1y'))[9].netWorth, 'w at 2025-12-10 is 1000.00, not 6555.55').toBe('1000.0000');
  });
  it('the control: the same member reading X sees X\'s card, checking and sums (the seat is live)', async () => {
    const l = await asUser(w.manager, async (_q, tx) => (await L()).liabilityAccounts(tx, o.x.e, '2026-03-10'));
    expect(l.map((a: any) => [a.custodialId, a.owed])).toEqual([[o.card, '77.7700']]);
    const g = await asUser(w.manager, async (_q, tx) => (await L()).accountGroups(tx, o.x.e, '2026-03-10'));
    expect(g[0].book, 'checking 5555.55 + savings 12.34').toBe('5567.8900');
    const b = await asUser(w.manager, async (_q, tx) => (await L()).balanceSheet(tx, o.x.e, '2026-03-10'));
    expect(b.liabilities.find((x: any) => x.systemKey === 'credit_cards').book).toBe('77.7700');
  });
});

describe('seats (criterion 9)', () => {
  it('owner and viewer read what the manager reads, on every read', async () => {
    for (const [fn, args] of [['netWorthSeries', ['2026-03-10', '1y']], ['balanceSheet', ['2026-03-10']], ['accountGroups', ['2026-03-10']], ['liabilityAccounts', ['2026-03-10']]] as const) {
      const m = await call('manager', fn, ...args);
      expect(await call('viewer', fn, ...args), `viewer ${fn}`).toEqual(m);
      expect(await call('owner', fn, ...args), `owner ${fn}`).toEqual(m);
    }
  });
  it('a user with no seat reads empty and zero, never an error and never a figure of the entity', async () => {
    const s = await call('outsider', 'netWorthSeries', '2026-03-10', '1y');
    expect(s.length).toBe(13);
    for (const p of s) expect(p.netWorth).toBe('0.0000');
    expect(await call('outsider', 'balanceSheet', '2026-03-10')).toEqual({ assets: [], liabilities: [] });
    expect(await call('outsider', 'liabilityAccounts', '2026-03-10')).toEqual([]);
    expect(await call('outsider', 'accountGroups', '2026-03-10')).toEqual(['cash', 'fixed_income', 'marketable', 'alternative'].map((nature) => ({ nature, book: '0.0000', accounts: [] })));
  });
});

describe('refusals', () => {
  it.each([['balanceSheet'], ['accountGroups'], ['liabilityAccounts']])('%s: a bad id -> bad_id, a bad date -> bad_date', async (fn) => {
    const l = await L();
    const e1 = await asUser(w.manager, (_q, tx) => l[fn](tx, 'nope', '2026-03-10')).then(() => null, (x: unknown) => x);
    expect([e1 instanceof l.LedgerInputError, (e1 as any)?.code]).toEqual([true, 'bad_id']);
    const e2 = await asUser(w.manager, (_q, tx) => l[fn](tx, w.e, '2026-02-30')).then(() => null, (x: unknown) => x);
    expect([e2 instanceof l.LedgerInputError, (e2 as any)?.code]).toEqual([true, 'bad_date']);
  });
});
