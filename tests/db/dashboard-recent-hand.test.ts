// POLY-227 criteria 1 and 2: Recent activity lists a hand entry when any of its lines is on an account the dashboard lists, hand-added
// accounts under Credit cards included, and never an entry of another entity. Expected values come from the lead's plan (POLY-227.md, first
// comment) and reads-seam.md (POLY-63): a listed hand-added line takes a custodial line's role for amount, categories and total. One listed
// line gives its signed amount (debit positive); two or more give null and the unsigned total. Nothing is taken from the build.
//
// Fixture (one fedWorld, its own Trust). "Store card" and "Gas card" are added by hand under Credit cards through the account route, the
// way a manager does it; Bank R is a custodial savings account with no feed, so hand lines on it are admitted (POLY-220). Newest first:
//   2026-01-24  "Card to card"         Gas card debit 5.00 / Store card credit 5.00     (two hand-added listed lines: amount null, total 5.00)
//   2026-01-22  "Store card payment"   Store card debit 42.00 / Bank R credit 42.00     (a hand-added line and a custodial one: null, 42.00)
//   2026-01-20  "Reimbursement"        groceries debit 15.00 / wages credit 15.00       (no counted line: NOT listed)
//   2026-01-18  "Store card purchase"  groceries debit 42.00 / Store card credit 42.00  (the bug's case: amount -42.00, category groceries)
//   2026-01-05  "Payroll" import +1000.00 to wages                                       (imported, a custodial row for contrast)
// The rule (lead, POLY-227.md): a hand entry is kept when any line is on a custodial account OR on an account the dashboard lists
// (accountGroups ∪ liabilityAccounts). A counted line is either kind; categories leave out every counted line's path. A hand entry on a
// tax_authority custodial is not pinned: no hand line reaches one (the route answers 422 not_postable; qa-verdict.md).
// The second entity X (helpers/dashboard.ts) is held by w's members too, so row-level security admits it and only the read's own entity
// scoping keeps it off w's list. Here X also gets a hand-added card and a hand entry on it, newer than all of w's:
//   2026-02-20  X "XOTHER store buy"   groceries debit 66.66 / XOTHER Store credit 66.66
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedWorld } from './helpers/feeds';
import { line, posted } from './helpers/manual';
import { asUser, custodialOf, handPost, one, raw, type World } from './helpers/posting';
import { api, connect, disconnect } from './helpers/web-api';
import { otherEntityOf, type Other } from './helpers/dashboard';

let db: string;
let w: World;
let o: Other;
const made: Record<string, string> = {};
const acct: Record<string, string> = {};

/** A leaf account added by hand under Credit cards through the account route (POLY-210), as the manager. */
async function handCard(x: World, name: string): Promise<string> {
  const parentId = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${x.e}' AND system_key = 'credit_cards'`);
  const r = await api('POST', `/api/v1/entities/${x.e}/accounts`, { handle: x.manager.handle, body: { parentId, name } });
  expect(r.status, r.text).toBe(201);
  return r.body.id as string;
}

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  acct.store = await handCard(w, 'Store card');
  acct.gas = await handCard(w, 'Gas card');
  acct.bankR = (await custodialOf(db, w.e, w.owner.handle, 'savings', 'Bank R')).account!;
  const pay = raw(w, { amount: '1000.00', date: '2026-01-05', payee: 'Payroll' });
  await handPost(w, w.manager, [pay], [{ account: w.cash, amount: '1000.00' }, { account: w.income, amount: '-1000.00' }]);
  const purchase = await posted(w, [line(w.expenses, 'debit', '42.00'), line(acct.store, 'credit', '42.00')], { date: '2026-01-18', description: 'Store card purchase' });
  const reimb = await posted(w, [line(w.expenses, 'debit', '15.00'), line(w.income, 'credit', '15.00')], { date: '2026-01-20', description: 'Reimbursement' });
  const payment = await posted(w, [line(acct.store, 'debit', '42.00'), line(acct.bankR, 'credit', '42.00')], { date: '2026-01-22', description: 'Store card payment' });
  const c2c = await posted(w, [line(acct.gas, 'debit', '5.00'), line(acct.store, 'credit', '5.00')], { date: '2026-01-24', description: 'Card to card' });
  Object.assign(made, { pay: pay.id, purchase: purchase.entryId, reimb: reimb.entryId, payment: payment.entryId, c2c: c2c.entryId });
  o = await otherEntityOf(db, w);
  const xStore = await handCard(o.x, 'XOTHER Store');
  made.xStoreBuy = (await posted(o.x, [line(o.x.expenses, 'debit', '66.66'), line(xStore, 'credit', '66.66')], { date: '2026-02-20', description: 'XOTHER store buy' })).entryId;
});
afterAll(() => disconnect());

type As = 'owner' | 'manager' | 'viewer' | 'outsider';
const P = async (): Promise<any> => (await import('../../packages/posting/src/index.ts')) as any;
const recent = async (as: As, entityId = w.e, limit = 50): Promise<any[]> => {
  const { recentActivity } = await P();
  return asUser(w[as], (_q, tx) => recentActivity(tx, entityId, limit));
};
const paths = async (): Promise<Map<string, string>> => {
  const { entryAccounts } = (await import('../../packages/ledger/src/index.ts')) as any;
  return new Map((await asUser(w.manager, (_q, tx) => entryAccounts(tx, w.e))).map((a: any) => [a.id, a.path]));
};

describe('criterion 1: a hand entry on a listed hand-added account is activity', () => {
  it('the fixture\'s premise: the dashboard lists Store card and Gas card under Credit cards, each with no custodial account', async () => {
    const { liabilityAccounts } = (await import('../../packages/ledger/src/index.ts')) as any;
    const l = await asUser(w.manager, (_q, tx) => liabilityAccounts(tx, w.e, '2026-02-01'));
    const by = new Map(l.map((a: any) => [a.accountId, a]));
    expect([by.get(acct.store)?.custodialId, by.get(acct.gas)?.custodialId]).toEqual([null, null]);
    expect([by.get(acct.store)?.owed, by.get(acct.gas)?.owed]).toEqual(['5.0000', '-5.0000']);
  });
  it('the Store card purchase is listed: one row, kind manual, its id the entry id, signed -42.00, category groceries, total 42.00', async () => {
    const p = await paths();
    const row = (await recent('manager')).find((x) => x.id === made.purchase);
    expect(row, 'the Store card purchase is in Recent activity').toBeDefined();
    expect(row).toEqual({
      kind: 'manual', id: made.purchase, entryId: made.purchase, postedDate: '2026-01-18', journalNumber: row.journalNumber,
      label: 'Store card purchase', categories: [p.get(w.expenses)], amount: '-42.00', currency: 'USD', total: '42.00',
    });
  });
  it('the Store card\'s own path is never a category: a counted line is not a category', async () => {
    const p = await paths();
    const text = JSON.stringify((await recent('manager')).map((x) => x.categories));
    expect(p.get(acct.store), 'premise: the card has a path').toBeTruthy();
    for (const k of ['store', 'gas', 'bankR']) expect(text, k).not.toContain(JSON.stringify(p.get(acct[k]!)));
  });
  it('newest first: Card to card, Store card payment, Store card purchase, Payroll; Reimbursement is left out', async () => {
    expect((await recent('manager')).map((x) => [x.kind, x.id, x.postedDate, x.label])).toEqual([
      ['manual', made.c2c, '2026-01-24', 'Card to card'],
      ['manual', made.payment, '2026-01-22', 'Store card payment'],
      ['manual', made.purchase, '2026-01-18', 'Store card purchase'],
      ['imported', made.pay, '2026-01-05', 'Payroll'],
    ]);
  });
  it('two listed lines (hand-added and custodial, or two hand-added) are a transfer: amount null, no category, total the sum moved', async () => {
    const by = new Map((await recent('manager')).map((x) => [x.id, x]));
    expect([by.get(made.payment)?.amount, by.get(made.payment)?.categories, by.get(made.payment)?.total]).toEqual([null, [], '42.00']);
    expect([by.get(made.c2c)?.amount, by.get(made.c2c)?.categories, by.get(made.c2c)?.total]).toEqual([null, [], '5.00']);
  });
  it('the cut comes after the filter: limit 1 is Card to card, limit 3 ends at the Store card purchase', async () => {
    expect((await recent('manager', w.e, 1)).map((x) => x.id)).toEqual([made.c2c]);
    expect((await recent('manager', w.e, 3)).map((x) => x.id)).toEqual([made.c2c, made.payment, made.purchase]);
  });
  it('a hand entry touching no counted account stays out, at every limit', async () => {
    for (const n of [1, 4, 5, 6, 50]) expect((await recent('manager', w.e, n)).some((x) => x.id === made.reimb), `limit ${n}`).toBe(false);
  });
  it('the rows are the Posted list\'s, in its order, less the entry with no listed line', async () => {
    const { reviewList } = await P();
    const list = await asUser(w.manager, (_q, tx) => reviewList(tx, w.e));
    const oracle = list.posted.filter((x: any) => x.entryId !== made.reimb).map((x: any) => [x.kind === 'imported' ? x.rawTransactionId : x.entryId, x.journalNumber]);
    expect((await recent('manager')).map((x) => [x.id, x.journalNumber])).toEqual(oracle);
  });
  it('owner and viewer read the same rows as the manager', async () => {
    const m = await recent('manager');
    expect(m.some((x) => x.id === made.purchase), 'premise: the purchase is listed').toBe(true);
    expect(await recent('viewer')).toEqual(m);
    expect(await recent('owner')).toEqual(m);
  });
});

describe('criterion 2: the seat rule holds for the widened rule', () => {
  it('w\'s list names nothing of X, its hand-added card entry included, for any member, though X\'s rows are newer', async () => {
    for (const who of ['owner', 'manager', 'viewer'] as const) {
      const rows = await recent(who);
      const text = JSON.stringify(rows);
      for (const leak of ['XOTHER', made.xStoreBuy!, o.handEntry, o.checkingRaw, o.cardRaw, ...o.accounts]) expect(text, `${who} ${leak}`).not.toContain(leak);
      expect(rows[0]?.id, `${who}: w's newest row first`).toBe(made.c2c);
    }
  });
  it('the control: the same member reading X gets X\'s hand-added card entry first, then X\'s other rows', async () => {
    const rows = await recent('manager', o.x.e);
    expect(rows.map((r: any) => r.id)).toEqual([made.xStoreBuy, o.handEntry, o.cardRaw, o.checkingRaw]);
    expect(rows[0].amount).toBe('-66.66');
  });
  it('a user with no seat reads [] for w and for X, never an error', async () => {
    expect(await recent('outsider')).toEqual([]);
    expect(await recent('outsider', o.x.e)).toEqual([]);
  });
});
