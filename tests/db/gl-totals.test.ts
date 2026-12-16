// POLY-206 (POLY-206d): the totals checks of inventory §4.5 (1-8), the lead's Q-A1 condition (the register ends at the chart's balance at every
// asOf, a reversal dated after asOf included) and the Q-P2 period as one constant. Fixture and worked figures: helpers/gl.ts (glBooks).
// Every expected figure is the fixture's own arithmetic or a superuser SQL sum; nothing is read from the build. Titles end [red if: …].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedWorld } from './helpers/feeds';
import { line, posted, rawEntry, rawLine } from './helpers/manual';
import { asUser, one, type User, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';
import { must } from './helpers/sql';
import { c, cents, gl, glBooks, reverseOn, rootOf, rowOf, type Books, type Ledger } from './helpers/gl';

let db: string;
let b: Books;
let L: Ledger;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  L = await gl();
  b = await glBooks(db);
});
afterAll(() => disconnect());

const chart = (asOf?: string, u: User = b.w.manager, e = b.w.e) => asUser(u, (_q, tx) => L.chartTree(tx, e, asOf));
const register = (accountId: string, o: { asOf?: string; page?: string; size?: string } = {}, w: World = b.w, u: User = w.manager) =>
  asUser(u, (_q, tx) => L.accountRegister(tx, w.e, accountId, { page: o.page, size: o.size }, o.asOf));
/** A row's figure in debit-positive terms, from its own stored normal side (inventory §4.1). */
const dp = (row: any, k: 'balance' | 'total'): bigint => (row.normalSide === 'debit' ? cents(row[k]) : -cents(row[k]));
/** Superuser oracle: the signed (debit-positive) sum of every line on `accountId` dated on or before asOf. */
const sqlSum = (accountId: string, asOf: string): bigint =>
  c(one(db, `SELECT coalesce(sum(l.base_amount), 0)::numeric(24,2)::text FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id
    WHERE l.account_id = '${accountId}' AND e.posting_date <= DATE '${asOf}'`));
const root = (tree: any, key: string) => rowOf(tree, rootOf(db, b.w.e, key));
/** Custodial Accounts and the Dashboard send four places (their own wire); exact to the cent or a failure. */
const cents4 = (s: string): bigint => { expect(s).toMatch(/^-?\d+\.\d{2}00$/); return cents(s.slice(0, -2)); };
const EXPENSE_ROOTS = ['investment_expense', 'deductible_expense', 'living_expense'] as const;

describe('§4.5.1 and §4.5.6: the balance sheet adds up at every asOf, and the year boundary moves NI into RE', () => {
  // Worked in helpers/gl.ts. 2025-12-31: A 45000 + 1000 + 2400 = 48400; E 46000; RE 0; NI 2400 (I1 is this year's). 2026-01-01: RE 2400, NI 0.
  // 2026-02-11 (after M5 and R5, before M5'): A = 45000 - 6000 + (1000 - 281.49 + 1000 + 50 - 50) + 3150 = 43868.51; L 1000; NI = 750 - 6281.49 = -5531.49.
  const WORKED: [string, { A: string; L: string; E: string; RE: string; NI: string }][] = [
    ['2025-12-31', { A: '48400.00', L: '0.00', E: '46000.00', RE: '0.00', NI: '2400.00' }],
    ['2026-01-01', { A: '48400.00', L: '0.00', E: '46000.00', RE: '2400.00', NI: '0.00' }],
    ['2026-02-11', { A: '43868.51', L: '1000.00', E: '46000.00', RE: '2400.00', NI: '-5531.49' }],
    ['2026-03-31', { A: '43908.51', L: '1000.00', E: '46000.00', RE: '2400.00', NI: '-5491.49' }],
  ];
  it.each(WORKED)('at %s: assets, liabilities, posted equity, RE and NI are the worked figures, and A = L + E + RE + NI [red if: a class, a contra, an inactive or a custodial account is left out of a root, the year boundary is off by a day, or one term reads another asOf]', async (asOf, want) => {
    const t = await chart(asOf);
    expect(t.asOf).toBe(asOf);
    const got = { A: root(t, 'assets').total, L: root(t, 'liabilities').total, E: root(t, 'equity').total, RE: t.equity.retainedEarnings, NI: t.equity.netIncome };
    expect(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, cents(v)]))).toEqual(Object.fromEntries(Object.entries(want).map(([k, v]) => [k, c(v)])));
    expect(cents(got.A) - cents(got.L) - cents(got.E) - cents(got.RE) - cents(got.NI), 'A - L - E - RE - NI').toBe(0n);
  });
  it('the default asOf is UTC today, the identity holds there, and M7 (dated tomorrow) counts nowhere: Petty cash reads 1758.51 [red if: asOf defaults to anything but UTC today, or a line after asOf counts]', async () => {
    const t = await chart();
    expect(t.asOf).toBe(b.today);
    expect(cents(rowOf(t, b.petty).balance)).toBe(c('1758.51'));
    const A = cents(root(t, 'assets').total), Lb = cents(root(t, 'liabilities').total), E = cents(root(t, 'equity').total);
    expect(A - Lb - E - cents(t.equity.retainedEarnings) - cents(t.equity.netIncome)).toBe(0n);
  });
  it('the computed equity lines are two money strings and nothing else (G13: no id, no link) [red if: either line carries an account id or any other key]', async () => {
    const t = await chart('2026-03-31');
    expect(Object.keys(t.equity).sort()).toEqual(['netIncome', 'retainedEarnings']);
    for (const v of Object.values(t.equity)) cents(v);
  });
});

describe('§4.5.2: every parent rolls up its children by parent id, on each row\'s own side', () => {
  it('at 2026-03-31, for every row: total = own balance + Σ children\'s totals in debit-positive terms; each own balance equals the SQL sum of its lines (balance-sheet rows) [red if: roll-up by number prefix, a child counted twice, or a side taken from the class]', async () => {
    const t = await chart('2026-03-31');
    const rows: any[] = t.accounts;
    for (const r of rows) {
      const kids = rows.filter((k) => k.parentId === r.id);
      expect(dp(r, 'total'), `${r.number} ${r.name}`).toBe(dp(r, 'balance') + kids.reduce((s, k) => s + dp(k, 'total'), 0n));
      if (['asset', 'liability', 'equity'].includes(r.class)) expect(dp(r, 'balance'), `${r.number} own lines`).toBe(sqlSum(r.id, '2026-03-31'));
    }
  });
  it('Sailboat: own 45000.00, total 39000.00 with the contra under it; Petty cash 1758.51; checking 3150.00; Boat loan 1000.00; Partner capital 46000.00 [red if: the contra adds to its parent, or a corrected pair is counted once]', async () => {
    const t = await chart('2026-03-31');
    const f = (id: string) => [cents(rowOf(t, id).balance), cents(rowOf(t, id).total)];
    expect(f(b.sailboat)).toEqual([c('45000.00'), c('39000.00')]);
    expect(f(b.petty)).toEqual([c('1758.51'), c('1758.51')]);
    expect(f(b.w.cash)).toEqual([c('3150.00'), c('3150.00')]);
    expect(f(b.loan)).toEqual([c('1000.00'), c('1000.00')]);
    expect(f(b.capital)).toEqual([c('46000.00'), c('46000.00')]);
  });
});

describe('§4.5.8: the contra account', () => {
  it('Accumulated depreciation reads 6000.00 on its own (credit) side, and its parent\'s total is its own balance less it [red if: the contra is shown on the class\'s side, or added to the parent]', async () => {
    const t = await chart('2026-03-31');
    const d = rowOf(t, b.accDep), s = rowOf(t, b.sailboat);
    expect([d.contra, d.normalSide, cents(d.balance), cents(d.total)]).toEqual([true, 'credit', c('6000.00'), c('6000.00')]);
    expect(cents(s.total)).toBe(cents(s.balance) - cents(d.total));
  });
  it('its register reads on its own side: one row, credit 6000.00, balance 6000.00 [red if: the register shows the contra in debit-positive terms]', async () => {
    const r = await register(b.accDep, { asOf: '2026-03-31' });
    expect(cents(r.balance)).toBe(c('6000.00'));
    expect(r.rows.map((x: any) => [x.entryId, cents(x.debit), cents(x.credit), cents(x.balance)])).toEqual([[b.entries.M3, 0n, c('6000.00'), c('6000.00')]]);
  });
});

describe('§4.5.3: the chart agrees with Custodial Accounts and the Dashboard at the same asOf', () => {
  // 2025-12-31 is I1's own date (checking +2400.00), so a chart that reads `< asOf` or another day disagrees there (plant run 6: at 2026-03-31
  // alone nothing is dated on asOf and the case stayed green). At 2025-12-31: checking 2400.00; A 48400.00, L 0.00, net worth 48400.00.
  it.each([['2026-03-31', '3150.00', '42908.51'], ['2025-12-31', '2400.00', '48400.00']])('at %s: the checking row\'s total equals Custodial Accounts\' book (%s), and the Dashboard\'s net worth equals assets less liabilities (%s) [red if: the chart and the other two screens disagree on a figure, a date or a sign]', async (asOf, book, net) => {
    const t = await chart(asOf);
    const cards = await asUser(b.w.manager, (_q, tx) => L.custodialSummary(tx, b.w.e, asOf));
    const chk = cards.find((x: any) => x.id === b.w.custodial);
    const sub = (t.accounts as any[]).filter((r) => r.custodial?.id === b.w.custodial).reduce((s, r) => s + dp(r, 'balance'), 0n);
    expect(sub).toBe(cents4(chk.book));
    expect(sub).toBe(c(book));
    const nw = await asUser(b.w.manager, (_q, tx) => L.netWorth(tx, b.w.e, asOf));
    expect(cents4(nw.current.netWorth)).toBe(cents(root(t, 'assets').total) - cents(root(t, 'liabilities').total));
    expect(cents4(nw.current.netWorth)).toBe(c(net));
  });
});

describe('§4.5.4 and §4.5.5: the register (live entries only, one row per entry, newest first)', () => {
  it('Petty cash at 2026-03-31: M6, M5\', M4, M2, M1 with balances 1758.51, 1788.51, 1718.51, 718.51, 1000.00; M5 and its reversal are not rows; M5\' is "corrected" [red if: a reversed pair shows as rows, the running balance runs the wrong way, or the replacement reads "posted"]', async () => {
    const r = await register(b.petty, { asOf: '2026-03-31' });
    const E = b.entries;
    expect(r.rows.map((x: any) => [x.entryId, x.postingDate, cents(x.debit), cents(x.credit), cents(x.balance), x.status])).toEqual([
      [E.M6, '2026-02-15', 0n, c('30.00'), c('1758.51'), 'posted'],
      [E.M5r, '2026-02-12', c('70.00'), 0n, c('1788.51'), 'corrected'],
      [E.M4, '2026-02-05', c('1000.00'), 0n, c('1718.51'), 'posted'],
      [E.M2, '2026-01-10', 0n, c('281.49'), c('718.51'), 'posted'],
      [E.M1, '2025-06-01', c('1000.00'), 0n, c('1000.00'), 'posted'],
    ]);
    expect(r.total).toBe(5);
    expect(r.rows[0].journalNumber).toBe(b.numbers.M6);
  });
  it.each([['petty'], ['cash'], ['accDep'], ['loan'], ['capital']] as const)('%s at 2026-03-31: the first row\'s balance is the chart\'s balance and the register\'s own; the last row\'s balance less its own net is 0 [red if: an opening is carried from nowhere, or the register and the chart disagree]', async (k) => {
    const id = k === 'cash' ? b.w.cash : b[k];
    const t = await chart('2026-03-31');
    const r = await register(id, { asOf: '2026-03-31' });
    const row = rowOf(t, id);
    expect(cents(r.rows[0].balance)).toBe(cents(row.balance));
    expect(cents(r.balance)).toBe(cents(row.balance));
    const last = r.rows.at(-1);
    const net = row.normalSide === 'debit' ? cents(last.debit) - cents(last.credit) : cents(last.credit) - cents(last.debit);
    expect(cents(last.balance) - net).toBe(0n);
  });
  it('link (seam @ 5480b2860) is null on every ordinary row: Petty cash and checking at 2026-03-31 [red if: link is filled on a row with no reversed pair]', async () => {
    for (const id of [b.petty, b.w.cash, b.accDep]) for (const x of (await register(id, { asOf: '2026-03-31' })).rows) expect(x.link, x.journalNumber).toBeNull();
  });
  it('Σ(debit - credit) over the live rows equals the SQL sum over every line, reversed pairs included (Petty cash 1758.51) [red if: a reversal is left out without its original, or the other way round]', async () => {
    const r = await register(b.petty, { asOf: '2026-03-31' });
    expect(r.rows.reduce((s: bigint, x: any) => s + cents(x.debit) - cents(x.credit), 0n)).toBe(sqlSum(b.petty, '2026-03-31'));
  });
  it('checking: the import with two bank lines on it (I2) is ONE row, debit 750.00 (Q-A2) [red if: one row per line]', async () => {
    const r = await register(b.w.cash, { asOf: '2026-03-31' });
    expect(r.rows.map((x: any) => [x.entryId, cents(x.debit), cents(x.balance)])).toEqual([[b.entries.I2, c('750.00'), c('3150.00')], [b.entries.I1, c('2400.00'), c('2400.00')]]);
  });
  it('the default asOf leaves out M7 (dated tomorrow): the register ends at 1758.51 and lists five rows [red if: the register reads past today]', async () => {
    const r = await register(b.petty);
    expect([cents(r.balance), r.total, r.asOf]).toEqual([c('1758.51'), 5, b.today]);
  });
});

describe('Q-A1 (lead\'s plan): a reversal dated away from its original still ends the register at the chart\'s balance', () => {
  // A fresh world: Petty cash opened 100.00 on 2026-03-01; X 2026-03-10 Petty +40 / Wages -40, reversed by a reversal dated 2026-03-20.
  //   asOf 2026-03-15: chart 140.00, X is live at asOf (its reversal is not yet dated) -> rows X 140.00, open 100.00.
  //   asOf 2026-03-25: chart 100.00 -> the pair is gone, one row.
  // And the other order: Y 2026-04-10 Petty +7 / Wages -7, reversed by a reversal dated 2026-04-05. asOf 2026-04-07: chart 93.00.
  let w: World; let petty: string; let open: string; let X: string; let Y: string;
  beforeAll(async () => {
    w = await fedWorld(db);
    petty = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '1460', 'Petty cash', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`);
    const cap = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '3450', 'Partner capital', 'equity', 'credit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'equity' RETURNING id`);
    open = (await posted(w, [line(petty, 'debit', '100.00'), line(cap, 'credit', '100.00')], { date: '2026-03-01' })).entryId;
    X = (await posted(w, [line(petty, 'debit', '40.00'), line(w.income, 'credit', '40.00')], { date: '2026-03-10' })).entryId;
    await reverseOn(w, w.manager, X, '2026-03-20');
    Y = (await posted(w, [line(petty, 'debit', '7.00'), line(w.income, 'credit', '7.00')], { date: '2026-04-10' })).entryId;
    await reverseOn(w, w.manager, Y, '2026-04-05');
  });
  const both = async (asOf: string) => {
    const t = await asUser(w.manager, (_q, tx) => L.chartTree(tx, w.e, asOf));
    const r = await asUser(w.manager, (_q, tx) => L.accountRegister(tx, w.e, petty, {}, asOf));
    return { chart: cents(rowOf(t, petty).balance), reg: cents(r.balance), top: r.rows[0] ? cents(r.rows[0].balance) : 0n, ids: r.rows.map((x: any) => x.entryId) };
  };
  it('asOf 2026-03-15, between X and its later reversal: chart 140.00, register ends at 140.00 with X as a live row [red if: liveness is judged by today instead of asOf, so X is hidden and the register reads 100.00]', async () => {
    expect(await both('2026-03-15')).toEqual({ chart: c('140.00'), reg: c('140.00'), top: c('140.00'), ids: [X, open] });
  });
  it('asOf 2026-03-25, after the reversal: chart 100.00, register 100.00, one row [red if: the reversed pair stays a row]', async () => {
    expect(await both('2026-03-25')).toEqual({ chart: c('100.00'), reg: c('100.00'), top: c('100.00'), ids: [open] });
  });
  it('the other order, asOf 2026-04-07 with Y\'s reversal dated before Y: chart 93.00 and the register ends at 93.00 [red if: a reversal whose original is after asOf is dropped from the register]', async () => {
    const got = await both('2026-04-07');
    expect([got.chart, got.reg, got.top]).toEqual([c('93.00'), c('93.00'), c('93.00')]);
    // link: the lone reversal names its original, though the original is dated after asOf (seam @ 5480b2860)
    const r = await asUser(w.manager, (_q, tx) => L.accountRegister(tx, w.e, petty, {}, '2026-04-07'));
    const lone = r.rows.find((x: any) => x.status === 'reversal');
    expect(lone?.link).toEqual({ journalNumber: one(db, `SELECT journal_number::text FROM public.journal_entry WHERE id = '${Y}'`), postingDate: '2026-04-10' });
  });
});

describe('Q-P2: Income and Expenses on the chart cover one period, set by ONE constant (the Principal decides month or year to date)', () => {
  // The single line to change on the Principal's answer: 'year' (Q-P2, decided 2026-12-15: 1 January of asOf's year to asOf).
  const PERIOD: 'month' | 'year' = 'year';
  // At asOf 2026-02-28. YTD (2026-01-01..02-28): Wages 750 + 50 - 50 + 70 = 820.00; Groceries 281.49 + 6000 = 6281.49; Old hobby 30.00.
  // MTD (2026-02-01..02-28): Wages 50 - 50 + 70 = 70.00; Groceries 0.00; Old hobby 30.00.
  const WANT = {
    year: { from: '2026-01-01', wages: '820.00', groceries: '6281.49', hobby: '30.00', income: '820.00', living: '6311.49' },
    month: { from: '2026-02-01', wages: '70.00', groceries: '0.00', hobby: '30.00', income: '70.00', living: '30.00' },
  }[PERIOD];
  it(`the read's constant is '${PERIOD}', the chart's period runs ${WANT.from}..2026-02-28, and each category and group shows that period's figure, the inactive Old hobby included [red if: the read's period and the constant disagree, the period leaks into the balance-sheet rows, or an inactive category is dropped]`, async () => {
    expect(L.CATEGORY_PERIOD).toBe(PERIOD);
    const t = await chart('2026-02-28');
    expect(t.period).toEqual({ from: WANT.from, to: '2026-02-28' });
    const f = (id: string) => cents(rowOf(t, id).total);
    expect([f(b.w.income), f(b.w.expenses), f(b.hobby)]).toEqual([c(WANT.wages), c(WANT.groceries), c(WANT.hobby)]);
    expect(rowOf(t, b.hobby).inactive).toBe(true);
    expect([cents(root(t, 'income').total), cents(root(t, 'living_expense').total)]).toEqual([c(WANT.income), c(WANT.living)]);
    for (const k of EXPENSE_ROOTS.filter((x) => x !== 'living_expense')) expect(cents(root(t, k).total), k).toBe(0n);
    // the balance-sheet rows ignore the period: Petty cash at 2026-02-28 is every line to date (1000 - 281.49 + 1000 + 50 - 50 + 70 - 30)
    expect(cents(rowOf(t, b.petty).balance)).toBe(c('1758.51'));
  });
});

describe('§4.5.7: the journal list', () => {
  const Q1 = { from: '2026-01-01', to: '2026-03-31' };
  const list = (o: Record<string, string> = {}, u: User = b.w.manager) => asUser(u, (_q, tx) => L.journalEntries(tx, b.w.e, { ...Q1, ...o }));
  it('2026 Q1 holds the eight entries I2, M2, M3, M4, M5, R5, M5\', M6; total 8; each amount = Σ debits = Σ credits of its lines (SQL) [red if: reversals are left out of the list, or amount sums both sides]', async () => {
    const r = await list({ size: '25' });
    const E = b.entries;
    expect(r.total).toBe(8);
    // allTotal (seam @ 5480b2860): every entry of the entity, any date: the eleven of glBooks, M7 (dated tomorrow) included
    expect(r.allTotal).toBe(11);
    expect(new Set(r.rows.map((x: any) => x.entryId))).toEqual(new Set([E.I2, E.M2, E.M3, E.M4, E.M5, E.R5, E.M5r, E.M6]));
    for (const x of r.rows) {
      const [deb, cre] = one(db, `SELECT sum(base_amount) FILTER (WHERE base_amount > 0)::numeric(24,2)::text || '|' || (-sum(base_amount) FILTER (WHERE base_amount < 0))::numeric(24,2)::text FROM public.journal_line WHERE entry_id = '${x.entryId}'`).split('|');
      expect(cents(x.amount), x.journalNumber).toBe(c(deb!));
      expect(cents(x.amount), x.journalNumber).toBe(c(cre!));
    }
    expect(cents(r.rows.find((x: any) => x.entryId === E.I2).amount)).toBe(c('750.00'));
  });
  it('statuses and links: M5 "reversed" by R5; R5 "reversal" of M5; M5\' "corrected", correcting M5; the rest "posted" with no links [red if: the links name the wrong entry or a status is computed from the date]', async () => {
    const r = await list();
    const by = (id: string) => r.rows.find((x: any) => x.entryId === id);
    const N = b.numbers, E = b.entries;
    expect([by(E.M5).status, by(E.M5).reversedBy]).toEqual(['reversed', N.R5]);
    expect([by(E.R5).status, by(E.R5).reverses]).toEqual(['reversal', N.M5]);
    expect([by(E.M5r).status, by(E.M5r).corrects]).toEqual(['corrected', [N.M5]]);
    for (const k of ['I2', 'M2', 'M3', 'M4', 'M6'] as const) expect([by(E[k]).status, by(E[k]).reverses, by(E[k]).reversedBy, by(E[k]).corrects], k).toEqual(['posted', null, null, []]);
  });
  it('the range is inclusive at both ends and reads posting dates: 2026-02-10..2026-02-12 holds M5, R5 and M5\' only [red if: a bound is exclusive or the range reads created_at]', async () => {
    const r = await list({ from: '2026-02-10', to: '2026-02-12' });
    expect(new Set(r.rows.map((x: any) => x.entryId))).toEqual(new Set([b.entries.M5, b.entries.R5, b.entries.M5r]));
    expect(r.total).toBe(3);
  });
  it('date_desc (the default) orders by date then journal number, both descending; amount_asc by amount then journal number [red if: ties are left to the database]', async () => {
    const r = await list();
    const N = b.numbers;
    expect(r.rows.map((x: any) => x.journalNumber)).toEqual([N.M6, N.M5r, N.R5, N.M5, N.M4, N.M3, N.M2, N.I2]);
    const a = await list({ sort: 'amount_asc' });
    // amounts: M6 30, M5 50, R5 50, M5' 70, M2 281.49, I2 750, M4 1000, M3 6000; the 50.00 tie by journal number ascending (M5 before R5)
    expect(a.rows.map((x: any) => x.journalNumber)).toEqual([N.M6, N.M5, N.R5, N.M5r, N.M2, N.I2, N.M4, N.M3]);
  });
});

describe('Q-P2 year to date: the chart\'s Income total less its Expenses totals equals Net income at every asOf', () => {
  const incomeLessExpenses = (t: any, e: string): bigint =>
    cents(rowOf(t, rootOf(db, e, 'income')).total) - EXPENSE_ROOTS.reduce((s, k) => s + cents(rowOf(t, rootOf(db, e, k)).total), 0n);
  it.each(['2025-06-01', '2025-12-31', '2026-01-01', '2026-01-20', '2026-02-11', '2026-02-28', '2026-03-31'])('glBooks at %s: Income - Expenses = equity.netIncome, the inactive Old hobby included [red if: the rows or the class totals use a period other than NI\'s (month to date, or all time)]', async (asOf) => {
    const t = await chart(asOf);
    expect(incomeLessExpenses(t, b.w.e)).toBe(cents(t.equity.netIncome));
  });
  it('glBooks at the default asOf (today) as well [red if: the default asOf and the period disagree]', async () => {
    const t = await chart();
    expect(incomeLessExpenses(t, b.w.e)).toBe(cents(t.equity.netIncome));
  });
  // Its own world, so the contra category moves no figure of glBooks. Petty cash, Wages, Groceries; Refunds (a contra expense category, credit);
  // Old club (made inactive after its entry).
  //   2025-12-20 Petty +100 / Wages -100;  2025-12-22 Groceries +40 / Petty -40;  2025-12-28 Petty +5 / Refunds -5
  //   2026-01-03 Old club +12 / Petty -12; 2026-01-04 Petty +3 / Refunds -3;      2026-01-06 Petty +50 / Wages -50
  // 2025-12-31: income 100.00; living expense 40 - 5 = 35.00; NI 65.00.  2026-01-01: all 0.00.  2026-01-31: income 50.00; 12 - 3 = 9.00; NI 41.00.
  let w: World; let refunds: string; let club: string;
  beforeAll(async () => {
    w = await fedWorld(db);
    const petty = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '1460', 'Petty cash', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`);
    refunds = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag, contra)
      SELECT '${w.e}', '7950', 'Refunds', 'expense', 'credit', 'USD', id, 'not_deductible', true FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'living_expense' RETURNING id`);
    club = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
      SELECT '${w.e}', '7960', 'Old club', 'expense', 'debit', 'USD', id, 'not_deductible' FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'living_expense' RETURNING id`);
    const p = (lines: ReturnType<typeof line>[], date: string) => posted(w, lines, { date });
    await p([line(petty, 'debit', '100.00'), line(w.income, 'credit', '100.00')], '2025-12-20');
    await p([line(w.expenses, 'debit', '40.00'), line(petty, 'credit', '40.00')], '2025-12-22');
    await p([line(petty, 'debit', '5.00'), line(refunds, 'credit', '5.00')], '2025-12-28');
    await p([line(club, 'debit', '12.00'), line(petty, 'credit', '12.00')], '2026-01-03');
    await p([line(petty, 'debit', '3.00'), line(refunds, 'credit', '3.00')], '2026-01-04');
    await p([line(petty, 'debit', '50.00'), line(w.income, 'credit', '50.00')], '2026-01-06');
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${club}'`, db);
  });
  it.each([
    ['2025-12-31', '100.00', '35.00', '65.00', '5.00'],
    ['2026-01-01', '0.00', '0.00', '0.00', '0.00'],
    ['2026-01-31', '50.00', '9.00', '41.00', '3.00'],
  ])('with a contra and an inactive category, at %s: income %s, living expense %s, NI %s, Refunds %s on its own side [red if: the contra category adds to expenses, the year boundary is not 1 January, or either side uses another period]', async (asOf, inc, exp, ni, ref) => {
    const t = await asUser(w.manager, (_q, tx) => L.chartTree(tx, w.e, asOf));
    expect([cents(rowOf(t, rootOf(db, w.e, 'income')).total), cents(rowOf(t, rootOf(db, w.e, 'living_expense')).total), cents(t.equity.netIncome), cents(rowOf(t, refunds).total)])
      .toEqual([c(inc), c(exp), c(ni), c(ref)]);
    expect(incomeLessExpenses(t, w.e)).toBe(cents(t.equity.netIncome));
    expect(rowOf(t, club).inactive).toBe(true);
  });
});

describe('lead\'s plan, third and fourth parts: the register of an income or expense account restarts each 1 January; a reversed pair across 1 January shows; lastOfYear marks the newest row of each year before asOf\'s', () => {
  // Its own world. Petty cash, Partner capital, Wages (income), Groceries (living expense).
  //   O  2025-11-01 Petty +1000 / Capital -1000      E1 2025-11-10 Groceries +20 / Petty -20      W 2025-12-01 Petty +300 / Wages -300
  //   E2 2025-12-15 Groceries +80 / Petty -80, reversed by R2 dated 2026-01-10 and replaced by E2' 2026-01-10 Groceries +85 / Petty -85 (the
  //      December expense corrected in January, the correction in January too; planted as poly_app: the product dates a reversal as its original)
  //   E3 2026-01-20 Groceries +5 / Petty -5
  // Groceries at 2026-01-31, newest first, the running balance from 0 on each 1 January:
  //   E3 10.00 posted; E2' 5.00 corrected; R2 -80.00 reversal; | 2025: E2 100.00 reversed; E1 20.00 posted. Header 10.00 = the chart's YTD 10.00.
  // Groceries at 2025-12-31: E2 100.00 (its reversal not yet dated: posted), E1 20.00; header 100.00 = chart.
  // Groceries at 2026-01-05: no 2026 row; header 0.00 = chart; the 2025 rows still listed (E2 posted, 100.00; E1 20.00).
  // Wages at 2026-01-31: header 0.00 = chart; one row, W, credit 300.00, balance 300.00 (2025's own running balance).
  // Petty cash (a balance-sheet account, no restart) at 2026-01-31: the crossing pair is hidden; E3 1190.00, E2' 1195.00, W 1280.00, E1 980.00, O 1000.00.
  let w: World; let petty: string; let E: Record<string, string>;
  beforeAll(async () => {
    w = await fedWorld(db);
    const mk = (key: string, n: string, name: string, cls: string, side: string) => one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '${n}', '${name}', '${cls}', '${side}', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${key}' RETURNING id`);
    petty = mk('assets', '1460', 'Petty cash', 'asset', 'debit');
    const cap = mk('equity', '3450', 'Partner capital', 'equity', 'credit');
    const p = async (lines: ReturnType<typeof line>[], date: string) => (await posted(w, lines, { date })).entryId;
    const O = await p([line(petty, 'debit', '1000.00'), line(cap, 'credit', '1000.00')], '2025-11-01');
    const E1 = await p([line(w.expenses, 'debit', '20.00'), line(petty, 'credit', '20.00')], '2025-11-10');
    const W = await p([line(petty, 'debit', '300.00'), line(w.income, 'credit', '300.00')], '2025-12-01');
    const E2 = await p([line(w.expenses, 'debit', '80.00'), line(petty, 'credit', '80.00')], '2025-12-15');
    const R2 = await reverseOn(w, w.manager, E2, '2026-01-10');
    const E2r = await asUser(w.manager, async (q) => {
      const id = await rawEntry(q, w, 'manual', { date: '2026-01-10', replaces: E2, description: 'Groceries corrected' });
      await rawLine(q, w, id, 1, w.expenses, '85.00');
      await rawLine(q, w, id, 2, petty, '-85.00');
      return id;
    });
    const E3 = await p([line(w.expenses, 'debit', '5.00'), line(petty, 'credit', '5.00')], '2026-01-20');
    E = { O, E1, W, E2, R2, E2r, E3 };
  });
  const both = async (accountId: string, asOf: string) => {
    const t = await asUser(w.manager, (_q, tx) => L.chartTree(tx, w.e, asOf));
    const r = await asUser(w.manager, (_q, tx) => L.accountRegister(tx, w.e, accountId, {}, asOf));
    return { chart: cents(rowOf(t, accountId).balance), header: cents(r.balance), rows: r.rows.map((x: any) => [x.entryId, cents(x.balance), x.status, x.lastOfYear]) };
  };
  it('Groceries at 2026-01-31: 2026 restarts at 0, the crossing pair is two rows "reversal" (2026) and "reversed" (2025), and the header equals the chart\'s 10.00 [red if: the pair is hidden, the balance runs across 1 January, or the header is all-time]', async () => {
    expect(await both(w.expenses, '2026-01-31')).toEqual({
      chart: c('10.00'), header: c('10.00'),
      rows: [[E.E3, c('10.00'), 'posted', false], [E.E2r, c('5.00'), 'corrected', false], [E.R2, c('-80.00'), 'reversal', false], [E.E2, c('100.00'), 'reversed', true], [E.E1, c('20.00'), 'posted', false]],
    });
  });
  it('link on the crossing pair: E2 (reversed) names R2 and its date, R2 (reversal) names E2 and its date; every other row null [red if: link points at the row itself, carries the wrong date, or is set on an ordinary row]', async () => {
    const r = await asUser(w.manager, (_q, tx) => L.accountRegister(tx, w.e, w.expenses, {}, '2026-01-31'));
    const num = (id: string) => one(db, `SELECT journal_number::text FROM public.journal_entry WHERE id = '${id}'`);
    expect(r.rows.map((x: any) => [x.entryId, x.link])).toEqual([
      [E.E3, null], [E.E2r, null], [E.R2, { journalNumber: num(E.E2), postingDate: '2025-12-15' }], [E.E2, { journalNumber: num(E.R2), postingDate: '2026-01-10' }], [E.E1, null],
    ]);
  });
  it('Groceries at 2025-12-31, before the reversal is dated: E2 is a live "posted" row and the header equals the chart\'s 100.00 [red if: the reversal is read with no asOf]', async () => {
    expect(await both(w.expenses, '2025-12-31')).toEqual({ chart: c('100.00'), header: c('100.00'), rows: [[E.E2, c('100.00'), 'posted', false], [E.E1, c('20.00'), 'posted', false]] });
  });
  it('Groceries at 2026-01-05, a year with no row yet: the header and the chart read 0.00, last year\'s rows still listed [red if: the header carries last year\'s figure, or past years are dropped]', async () => {
    expect(await both(w.expenses, '2026-01-05')).toEqual({ chart: 0n, header: 0n, rows: [[E.E2, c('100.00'), 'posted', true], [E.E1, c('20.00'), 'posted', false]] });
  });
  it('Wages at 2026-01-31 (an income account, last row in 2025): header 0.00 = chart, the row keeps 2025\'s balance 300.00 on the credit side [red if: income accounts do not restart, or read on the debit side]', async () => {
    expect(await both(w.income, '2026-01-31')).toEqual({ chart: 0n, header: 0n, rows: [[E.W, c('300.00'), 'posted', true]] });
  });
  it('Petty cash at 2026-01-31 (balance sheet): no restart, and the crossing pair is hidden as before; header 1190.00 = chart [red if: the restart or the cross-year rule reaches a balance-sheet account]', async () => {
    expect(await both(petty, '2026-01-31')).toEqual({
      chart: c('1190.00'), header: c('1190.00'),
      rows: [[E.E3, c('1190.00'), 'posted', false], [E.E2r, c('1195.00'), 'corrected', false], [E.W, c('1280.00'), 'posted', false], [E.E1, c('980.00'), 'posted', false], [E.O, c('1000.00'), 'posted', false]],
    });
  });
});

describe('the register\'s paging (lead, before the one-pass rewrite): page 2 carries the running balance on, and a page past the end is empty with the right total', () => {
  // Its own world: Groceries (an expense, so the balance restarts on 1 January) against Petty cash.
  //   2025-11-01 .. 2025-11-20: twenty entries, the i-th Groceries +i.00 -> 2025's running balance after i is i(i+1)/2 (1, 3, 6, ... 210)
  //   2026-01-01 .. 2026-01-10: ten entries of 100.00 each -> 2026's running balance 100, 200, ... 1000
  // At asOf 2026-01-31, size 25, newest first: page 1 = the ten 2026 rows (1000 .. 100), then 2025 i = 20 .. 6 (210 .. 21; i = 20 is lastOfYear);
  // page 2 = 2025 i = 5 .. 1 (15, 10, 6, 3, 1); page 3 = no row; total 30 on every page; header 1000.00 = the chart's year to date.
  let w: World; let E25: string[]; let E26: string[];
  beforeAll(async () => {
    w = await fedWorld(db);
    const petty = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '1460', 'Petty cash', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`);
    E25 = []; E26 = [];
    for (let i = 1; i <= 20; i++) E25.push((await posted(w, [line(w.expenses, 'debit', `${i}.00`), line(petty, 'credit', `${i}.00`)], { date: `2025-11-${String(i).padStart(2, '0')}` })).entryId);
    for (let j = 1; j <= 10; j++) E26.push((await posted(w, [line(w.expenses, 'debit', '100.00'), line(petty, 'credit', '100.00')], { date: `2026-01-${String(j).padStart(2, '0')}` })).entryId);
  });
  const page = (p: string) => register(w.expenses, { asOf: '2026-01-31', page: p, size: '25' }, w);
  const tri = (i: number) => c(`${(i * (i + 1)) / 2}.00`);
  it('page 1: ten 2026 rows then 2025 from i = 20 down to 6, each with its own year\'s running balance; total 30; header 1000.00 [red if: the window runs over the page instead of the account]', async () => {
    const r = await page('1');
    const want = [...[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((j) => [E26[j - 1], c(`${j * 100}.00`), false]), ...[20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6].map((i) => [E25[i - 1], tri(i), i === 20])];
    expect(r.rows.map((x: any) => [x.entryId, cents(x.balance), x.lastOfYear])).toEqual(want);
    expect([r.total, r.page, r.size, cents(r.balance)]).toEqual([30, 1, 25, c('1000.00')]);
  });
  it('page 2 carries 2025\'s running balance on from page 1: i = 5 .. 1 read 15, 10, 6, 3, 1; total 30 [red if: page 2 restarts its running balance, or the count is the page\'s]', async () => {
    const r = await page('2');
    expect(r.rows.map((x: any) => [x.entryId, cents(x.balance)])).toEqual([5, 4, 3, 2, 1].map((i) => [E25[i - 1], tri(i)]));
    expect([r.total, r.page, cents(r.balance)]).toEqual([30, 2, c('1000.00')]);
  });
  it('page 3, past the last row: no rows, total still 30, header still 1000.00 [red if: the total is read from the page\'s rows (0 on an empty page)]', async () => {
    const r = await page('3');
    expect([r.rows, r.total, r.page, cents(r.balance)]).toEqual([[], 30, 3, c('1000.00')]);
  });
});
