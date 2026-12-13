// POLY-108d slice 4: packages/ledger custodial.ts against the real database (arch-ruling.md 2, 3, 9.1 items 3 to 12, addendum 1 and 2).
// Every call takes the caller's transaction from the real withSession. Texts and shapes come from the ruling, never from the build.
// Each case names the wrong build it must catch. Red today: custodial.ts does not exist (the import fails), so every case fails.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, expectGuardsArmed, ledgerFixture, scratchEntity, withLineGuardOff, type LedgerFx } from './helpers/ledger';
import { BASE_COUNT, BASE_NUMBERS, acct, plantCategory } from './helpers/chart';
/** Seeded numbers come from the ruling's map (BASE_NUMBERS), never re-pinned as literals in the cases. */
const NB = (key: string): string => BASE_NUMBERS[key]![0];

let f: LedgerFx;
let L: any; // typeof import('../../packages/ledger/src/index.ts'), loose until the build lands
const O = ID.owner, M = ID.manager, V = ID.viewer, X = ID.outsider;
const rows = (sql: string) => must(sql, f.db).rows;
const one = (sql: string): string => rows(sql)[0]![0]!;
const count = (sql: string) => Number(one(sql));
const mk = (uid: string, entityId: string, i: object) => f.tenant(uid, (tx) => L.createCustodialAccount(tx, { entityId, name: 'n', institution: 'Bank Y', accountType: 'checking', ...i }));
const ent = (owner = O) => scratchEntity(f, owner);
/** The ledger sub-accounts of a custodial, [number, name, parent number, class, side, nature, currency], by number. */
const subs = (cust: string) => rows(`SELECT a.number, a.name, p.number, a.class, a.normal_side, a.nature_class, a.currency FROM public.ledger_account a
  JOIN public.ledger_account p ON p.id = a.parent_id WHERE a.custodial_account_id = '${cust}' ORDER BY a.number`).map((r) => r.map((c) => (c === '' ? null : c))); // psql -At prints null as an empty string
const nameOf = (cust: string, nature: string) => one(`SELECT name FROM public.ledger_account WHERE custodial_account_id = '${cust}' AND nature_class = '${nature}'`);
const custCount = (e: string) => count(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${e}'`);
const acctCount = (e: string) => count(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`);
const SEEDED_KEY: Record<string, string> = { '31': 'opening_balance_equity' }; // POLY-65: the seeded account by system_key, never by its number
const seeded = (e: string, no: string) => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = '${SEEDED_KEY[no] ?? no}'`);

beforeAll(async () => {
  f = await ledgerFixture();
  L = await import('../../packages/ledger/src/index.ts');
});
afterAll(async () => { try { expectGuardsArmed(f.db); } finally { await f?.close(); } });

describe('createCustodialAccount: the exact sub-accounts per type (O6, item 5)', () => {
  // Mutant: "at least" checks; a brokerage that also makes marketable accounts up front; tax_authority with accounts.
  it.each([
    ['checking', 'Bank Y checking', [[`${NB('cash')}-001`, 'Bank Y checking', NB('cash'), 'asset', 'debit', 'cash', 'USD']]],
    ['savings', 'Bank Y savings', [[`${NB('cash')}-001`, 'Bank Y savings', NB('cash'), 'asset', 'debit', 'cash', 'USD']]],
    ['brokerage', 'Bank Y brokerage', [[`${NB('cash')}-001`, 'Bank Y brokerage', NB('cash'), 'asset', 'debit', 'cash', 'USD']]],
    ['crypto_wallet', 'Bank Y crypto exchange', [[`${NB('alternative')}-001`, 'Bank Y crypto exchange', NB('alternative'), 'asset', 'debit', 'alternative', 'USD']]],
    ['credit_card', 'Bank Y credit card', [[`${NB('credit_cards')}-001`, 'Bank Y credit card', NB('credit_cards'), 'liability', 'credit', null, 'USD']]],
    ['tax_authority', '', []],
  ])('%s', async (type, _base, want) => {
    const e = await ent();
    const { id } = await mk(O, e, { accountType: type });
    expect(subs(id)).toEqual(want);
    expect(acctCount(e)).toBe(BASE_COUNT + want.length);
    expect(one(`SELECT account_type FROM public.custodial_account WHERE id = '${id}'`)).toBe(type);
  });
  it('returns { id } of the custodial row and stores the mask upper-cased, currency USD', async () => {
    const e = await ent();
    const r = await mk(O, e, { name: 'Main', institution: 'Bank Y', numberLast4: 'ab12' });
    expect(Object.keys(r)).toEqual(['id']);
    expect(rows(`SELECT entity_id, name, institution, number_mask, currency FROM public.custodial_account WHERE id = '${r.id}'`)).toEqual([[e, 'Main', 'Bank Y', 'AB12', 'USD']]);
  });
  it('a custodial with no mask stores null', async () => {
    const e = await ent();
    const r = await mk(O, e, {});
    expect(one(`SELECT number_mask IS NULL FROM public.custodial_account WHERE id = '${r.id}'`)).toBe('t');
  });
});

describe('sibling masks (O6 naming, items 3 and 4)', () => {
  // Mutant: "always add the mask" (the first create would carry one).
  it('the first account of its kind carries the base name, no mask', async () => {
    const e = await ent();
    const a = await mk(O, e, { numberLast4: '1111' });
    expect(nameOf(a.id, 'cash')).toBe('Bank Y checking');
  });
  // Mutant: an unrenamed sibling (only the new account's name asserted).
  it('a second checking at one institution: the new sub-account is masked AND the first is renamed', async () => {
    const e = await ent();
    const a = await mk(O, e, { numberLast4: '1111' });
    const b = await mk(O, e, { numberLast4: '2222' });
    expect(nameOf(a.id, 'cash')).toBe('Bank Y checking ··1111');
    expect(nameOf(b.id, 'cash')).toBe('Bank Y checking ··2222');
    expect(subs(b.id)[0]![0]).toBe(`${NB('cash')}-002`);
    const c = await mk(O, e, { numberLast4: '3333' });
    expect(nameOf(a.id, 'cash')).toBe('Bank Y checking ··1111');
    expect(nameOf(b.id, 'cash')).toBe('Bank Y checking ··2222');
    expect(nameOf(c.id, 'cash')).toBe('Bank Y checking ··3333');
    expect(subs(c.id)[0]![0]).toBe(`${NB('cash')}-003`);
  });
  // Mutants: type not in the sibling key; institution not in the key.
  it('checking plus savings at one institution, and two checkings at two institutions: no masks', async () => {
    const e = await ent();
    const a = await mk(O, e, { numberLast4: '1111' });
    const s = await mk(O, e, { accountType: 'savings', numberLast4: '2222' });
    const c = await mk(O, e, { institution: 'Other Bank', numberLast4: '3333' });
    expect(nameOf(a.id, 'cash')).toBe('Bank Y checking');
    expect(nameOf(s.id, 'cash')).toBe('Bank Y savings');
    expect(nameOf(c.id, 'cash')).toBe('Other Bank checking');
  });
  // Mutant: a case- or space-sensitive key.
  it('"Bank Y" and " bank y " are siblings', async () => {
    const e = await ent();
    const a = await mk(O, e, { institution: 'Bank Y', numberLast4: '1111' });
    const b = await mk(O, e, { institution: ' bank y ', numberLast4: '2222' });
    expect(nameOf(a.id, 'cash')).toBe('Bank Y checking ··1111');
    expect(nameOf(b.id, 'cash')).toMatch(/··2222$/);
  });
  // Mutant: a rename of every sibling regardless of what the user typed.
  it('a sibling sub-account whose name the user edited keeps it; the new one is still masked', async () => {
    const e = await ent();
    const a = await mk(O, e, { numberLast4: '1111' });
    const subA = one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${a.id}' AND nature_class = 'cash'`);
    await f.tenant(O, (tx) => f.q(tx, `UPDATE public.ledger_account SET name = 'My own name' WHERE id = '${subA}'`));
    const b = await mk(O, e, { numberLast4: '2222' });
    expect(nameOf(a.id, 'cash')).toBe('My own name');
    expect(nameOf(b.id, 'cash')).toBe('Bank Y checking ··2222');
  });
  it('a custodial with no mask keeps the base name, and a sibling with no mask is not renamed', async () => {
    const e = await ent();
    const a = await mk(O, e, {});
    const b = await mk(O, e, { numberLast4: '2222' });
    const c = await mk(O, e, {});
    expect(nameOf(a.id, 'cash')).toBe('Bank Y checking');
    expect(nameOf(b.id, 'cash')).toBe('Bank Y checking ··2222');
    expect(nameOf(c.id, 'cash')).toBe('Bank Y checking');
  });
  it('a sibling in another entity is not renamed', async () => {
    const e1 = await ent();
    const e2 = await ent();
    const a = await mk(O, e1, { numberLast4: '1111' });
    await mk(O, e2, { numberLast4: '2222' });
    expect(nameOf(a.id, 'cash')).toBe('Bank Y checking');
  });
});

describe('createCustodialAccount refusals', () => {
  // Mutant 16 of 9.1 and addendum 1 M2: a viewer of the SAME entity reaches the sub-account inserts, or a raw 42501 escapes.
  it.each([['a viewer of the same entity', V], ['a non-member', X]])('%s is LedgerRefused not_found, and nothing is written', async (_l, who) => {
    const e = f.S.entity;
    const c0 = custCount(e);
    const a0 = acctCount(e);
    const err: any = await f.tenant(who, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank Y', accountType: 'checking' })).then(() => null, (x: unknown) => x);
    expect(err, 'expected a refusal').not.toBeNull();
    expect(err).toBeInstanceOf(L.LedgerRefused);
    expect(err.code).toBe('not_found');
    expect(custCount(e)).toBe(c0);
    expect(acctCount(e)).toBe(a0);
  });
  it('a manager of A who is only a viewer of B is refused on B, and B is unchanged', async () => {
    const B = await ent(O);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${B}', '${M}', 'viewer')`, f.db);
    const c0 = custCount(B);
    const err: any = await f.tenant(M, (tx) => L.createCustodialAccount(tx, { entityId: B, name: 'n', institution: 'Bank Y', accountType: 'checking' })).then(() => null, (x: unknown) => x);
    expect(err).toBeInstanceOf(L.LedgerRefused);
    expect(custCount(B)).toBe(c0);
    // positive: the same manager creates in A
    await mk(M, f.S.entity, {});
  });
  // Mutant: input outside the bounds reaching the database, or the wrong code.
  it.each([
    ['empty name', { name: '' }], ['name of 81 characters', { name: 'x'.repeat(81) }], ['empty institution', { institution: '' }],
    ['institution of 81 characters', { institution: 'x'.repeat(81) }], ['unknown type', { accountType: 'loan' }],
    ['a 3-character mask', { numberLast4: '123' }], ['a 5-character mask', { numberLast4: '12345' }], ['a mask with a symbol', { numberLast4: '12-4' }],
  ])('%s is LedgerInputError bad_custodial before any statement', async (_l, over) => {
    const e = await ent();
    const err: any = await mk(O, e, over).then(() => null, (x: unknown) => x);
    expect(err).toBeInstanceOf(L.LedgerInputError);
    expect(err.code).toBe('bad_custodial');
    expect(custCount(e)).toBe(0);
    expect(acctCount(e)).toBe(BASE_COUNT);
  });
  it('the bounds are inclusive: 80-character name and institution, a 4-character mask (positive)', async () => {
    const e = await ent();
    await mk(O, e, { name: 'x'.repeat(80), institution: 'y'.repeat(80), numberLast4: 'A1b2' });
    expect(custCount(e)).toBe(1);
  });
  // Mutant: a failure after the custodial insert leaves the row (the create is one transaction).
  it('a failure inside the transaction rolls the whole create back', async () => {
    const e = await ent();
    await f.tenant(O, async (tx) => { await L.createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank Y', accountType: 'checking' }); throw new Error('boom'); }).catch(() => {});
    expect(custCount(e)).toBe(0);
    expect(acctCount(e)).toBe(BASE_COUNT);
  });
});

describe('concurrency (item 12, A1)', () => {
  const gap = (ms: number) => new Promise((r) => setTimeout(r, ms));
  // Mutant: no parent lock (both read the same highest suffix: 23505 or one unrenamed sibling).
  it('two creates of a checking at one institution on two connections: distinct numbers, both masked, the second waited', async () => {
    const e = await ent();
    let firstCommitted = 0;
    let secondDone = 0;
    const t1 = f.tenantFresh(O, async (tx) => {
      const r = await L.createCustodialAccount(tx, { entityId: e, name: 'a', institution: 'Bank Y', accountType: 'checking', numberLast4: '1111' });
      await gap(600);
      firstCommitted = Date.now();
      return r;
    });
    await gap(150);
    const t2 = f.tenantFresh(O, async (tx) => {
      const r = await L.createCustodialAccount(tx, { entityId: e, name: 'b', institution: 'Bank Y', accountType: 'checking', numberLast4: '2222' });
      secondDone = Date.now();
      return r;
    });
    const [a, b] = await Promise.all([t1, t2]);
    expect(secondDone, 'the second create finished before the first committed: no lock').toBeGreaterThanOrEqual(firstCommitted);
    expect([subs(a.id)[0]![0], subs(b.id)[0]![0]].sort()).toEqual([`${NB('cash')}-001`, `${NB('cash')}-002`]);
    expect(nameOf(a.id, 'cash')).toBe('Bank Y checking ··1111');
    expect(nameOf(b.id, 'cash')).toBe('Bank Y checking ··2222');
  });
  it('two subAccountFor calls for one new nature on two connections give one account and no 23505 (A1)', async () => {
    const e = await ent();
    const { id } = await mk(O, e, { accountType: 'brokerage' });
    let firstCommitted = 0;
    let secondDone = 0;
    const t1 = f.tenantFresh(O, async (tx) => {
      const r = await L.subAccountFor(tx, id, 'marketable');
      await gap(500);
      firstCommitted = Date.now();
      return r;
    });
    await gap(150);
    const t2 = f.tenantFresh(O, async (tx) => {
      const r = await L.subAccountFor(tx, id, 'marketable');
      secondDone = Date.now();
      return r;
    });
    const [x, y] = await Promise.all([t1, t2]);
    expect(x).toBe(y);
    expect(secondDone).toBeGreaterThanOrEqual(firstCommitted);
    expect(count(`SELECT count(*) FROM public.ledger_account WHERE custodial_account_id = '${id}' AND nature_class = 'marketable'`)).toBe(1);
  });
});

describe('subAccountFor and createOtherAsset', () => {
  // Mutants: always creates; creates under the wrong parent; wrong numbering.
  it('get or create: the same id twice, the new account under the nature parent as P-NNN, named from the base name', async () => {
    const e = await ent();
    const { id } = await mk(O, e, { accountType: 'brokerage', institution: 'Custodian X' });
    const a = await f.tenant(O, (tx) => L.subAccountFor(tx, id, 'marketable'));
    const b = await f.tenant(O, (tx) => L.subAccountFor(tx, id, 'marketable'));
    expect(a).toBe(b);
    expect(rows(`SELECT number, name, class, normal_side, nature_class, parent_id, custodial_account_id FROM public.ledger_account WHERE id = '${a}'`))
      .toEqual([[`${NB('marketable')}-001`, 'Custodian X brokerage', 'asset', 'debit', 'marketable', acct(f.db, e, 'marketable').id, id]]);
    // the cash sub-account made at create is returned, not duplicated
    const cash = await f.tenant(O, (tx) => L.subAccountFor(tx, id, 'cash'));
    expect(cash).toBe(one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${id}' AND nature_class = 'cash'`));
    expect(count(`SELECT count(*) FROM public.ledger_account WHERE custodial_account_id = '${id}'`)).toBe(2);
  });
  it('subAccountFor by a viewer is LedgerRefused not_found and creates nothing', async () => {
    const { id } = await mk(O, f.S.entity, { accountType: 'brokerage' });
    const n0 = count(`SELECT count(*) FROM public.ledger_account WHERE custodial_account_id = '${id}'`);
    const err: any = await f.tenant(V, (tx) => L.subAccountFor(tx, id, 'fixed_income')).then(() => null, (x: unknown) => x);
    expect(err).toBeInstanceOf(L.LedgerRefused);
    expect(count(`SELECT count(*) FROM public.ledger_account WHERE custodial_account_id = '${id}'`)).toBe(n0);
  });
  // Item 10: real estate appears in balances and not in natureTotals.
  it('createOtherAsset: parent 1, nature and custodial null, asset, debit, numbered 1-NNN', async () => {
    const e = await ent();
    const a = await f.tenant(O, (tx) => L.createOtherAsset(tx, e, 'House on Elm'));
    const b = await f.tenant(O, (tx) => L.createOtherAsset(tx, e, 'Cabin'));
    expect(rows(`SELECT number, name, class, normal_side, nature_class IS NULL, custodial_account_id IS NULL, parent_id = '${acct(f.db, e, 'assets').id}' FROM public.ledger_account WHERE id IN ('${a}', '${b}') ORDER BY number`))
      .toEqual([[`${NB('assets')}-001`, 'House on Elm', 'asset', 'debit', 't', 't', 't'], [`${NB('assets')}-002`, 'Cabin', 'asset', 'debit', 't', 't', 't']]);
  });
});

describe('custodialSummary and natureTotals (items 6, 9, 10, 11)', () => {
  let e: string;
  let bro: string, chk: string, card: string, tax: string;
  let broCash: string, broMkt: string, chkCash: string, cardAcc: string, house: string;
  // POLY-216 (SC §4.1 exemption): the balances under test sit on custodial and securities accounts, which no hand marker admits (L3), so the entry is written
  // marked `manual` with the hand line guards off (per-file database, re-armed in finally, pinned in afterAll).
  const post = (date: string, lines: [string, string][]) => withLineGuardOff(f.db, () => f.tenant(O, (tx) => L.postEntry(tx, {
    sourceRef: 'manual', entityId: e, postingDate: date, description: 'qa', lines: lines.map(([accountId, amt]) => ({ accountId, currency: 'USD', nativeAmount: amt, baseAmount: amt })),
  })));
  const sum = (asOf: string) => f.tenant(V, (tx) => L.custodialSummary(tx, e, asOf));
  beforeAll(async () => {
    e = await ent();
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${V}', 'viewer')`, f.db); // scratchEntity seats the owner only: V reads the summary as a viewer of e
    bro = (await mk(O, e, { name: 'Brokerage', institution: 'Custodian X', accountType: 'brokerage', numberLast4: '4821' })).id;
    chk = (await mk(O, e, { name: 'Checking', institution: 'Bank Y', accountType: 'checking', numberLast4: '1234' })).id;
    card = (await mk(O, e, { name: 'Visa', institution: 'Bank Y', accountType: 'credit_card', numberLast4: '2208' })).id;
    tax = (await mk(O, e, { name: 'IRS', institution: 'IRS', accountType: 'tax_authority' })).id;
    broCash = one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${bro}' AND nature_class = 'cash'`);
    broMkt = await f.tenant(O, (tx) => L.subAccountFor(tx, bro, 'marketable'));
    chkCash = one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${chk}' AND nature_class = 'cash'`);
    cardAcc = one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${card}'`);
    house = await f.tenant(O, (tx) => L.createOtherAsset(tx, e, 'House'));
    const eq = acct(f.db, e, 'opening_balance_equity').id;
    const exp = plantCategory(f.db, e, 'living_expense', 'qa expense', 'not_deductible');
    await post('2026-01-10', [[broCash, '1000.0000'], [eq, '-1000.0000']]);
    await post('2026-01-11', [[broMkt, '2500.0000'], [eq, '-2500.0000']]);
    await post('2026-01-12', [[chkCash, '100.0000'], [eq, '-100.0000']]);
    await post('2026-01-13', [[exp, '300.0000'], [cardAcc, '-300.0000']]); // a charge
    await post('2026-01-14', [[cardAcc, '120.0000'], [chkCash, '-120.0000']]); // a payment
    await post('2026-01-15', [[house, '9000.0000'], [eq, '-9000.0000']]);
    await post('2099-01-01', [[chkCash, '7777.0000'], [eq, '-7777.0000']]); // in the future
  });
  const byId = (items: any[], id: string) => items.find((i) => i.id === id);

  // Mutants: book = cash; the card flipped to positive or asserted by magnitude; tax_authority listed; real estate listed.
  it('lists one item per custodial, excluding tax authorities, with exact book, cash, market and unrealized strings', async () => {
    const s = await sum('2026-06-30');
    expect(s.map((i: any) => i.id).sort()).toEqual([bro, chk, card].sort());
    expect(byId(s, tax)).toBeUndefined();
    expect(byId(s, bro)).toMatchObject({ name: 'Brokerage', institution: 'Custodian X', accountType: 'brokerage', numberLast4: '4821', book: '3500.0000', cash: '1000.0000', market: null, unrealized: null });
    expect(byId(s, chk)).toMatchObject({ accountType: 'checking', numberLast4: '1234', book: '-20.0000', cash: '-20.0000', market: '-20.0000', unrealized: '0.0000' });
    expect(byId(s, card)).toMatchObject({ accountType: 'credit_card', book: '-180.0000', cash: null, market: '-180.0000', unrealized: null });
  });
  // Mutant 9: a summary that ignores the date.
  it('lines dated after asOf are not summed', async () => {
    expect(byId(await sum('2026-01-12'), chk)).toMatchObject({ book: '100.0000', cash: '100.0000' });
    expect(byId(await sum('2099-01-01'), chk)).toMatchObject({ book: '7757.0000' });
    expect(byId(await sum('2026-01-09'), bro)).toMatchObject({ book: '0.0000', cash: '0.0000', market: '0.0000', unrealized: '0.0000' });
  });
  it('createdAt is the row created_at as ISO 8601', async () => {
    const s = await sum('2026-06-30');
    const want = new Date(one(`SELECT created_at FROM public.custodial_account WHERE id = '${chk}'`)).toISOString();
    expect(new Date(byId(s, chk).createdAt).toISOString()).toBe(want);
    expect(byId(s, chk).createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
  // Mutant: a zero-balance non-cash sub-account nulls market (nonCash means a balance other than 0).
  it('a brokerage with a zero-balance marketable sub-account and cash only keeps market = book', async () => {
    const e2 = await ent();
    const b = (await mk(O, e2, { accountType: 'brokerage', institution: 'Z' })).id;
    await f.tenant(O, (tx) => L.subAccountFor(tx, b, 'marketable'));
    const c = one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${b}' AND nature_class = 'cash'`);
    await withLineGuardOff(f.db, () => f.tenant(O, (tx) => L.postEntry(tx, { sourceRef: 'manual', entityId: e2, postingDate: '2026-01-01', description: 'q', lines: [
      { accountId: c, currency: 'USD', nativeAmount: '5.0000', baseAmount: '5.0000' }, { accountId: seeded(e2, '31'), currency: 'USD', nativeAmount: '-5.0000', baseAmount: '-5.0000' }] })));
    const s = await f.tenant(O, (tx) => L.custodialSummary(tx, e2, '2026-06-30'));
    expect(s[0]).toMatchObject({ book: '5.0000', cash: '5.0000', market: '5.0000', unrealized: '0.0000' });
  });
  // Mutant 11: only a tax authority present must read as empty.
  it('an entity with only a tax authority, and an entity with nothing, summarise to []', async () => {
    const e3 = await ent();
    await mk(O, e3, { accountType: 'tax_authority', institution: 'IRS' });
    expect(await f.tenant(O, (tx) => L.custodialSummary(tx, e3, '2026-06-30'))).toEqual([]);
    const none = await ent(); // made before the transaction opens: an entity cannot be created inside a session
    expect(await f.tenant(O, (tx) => L.custodialSummary(tx, none, '2026-06-30'))).toEqual([]);
  });
  it('a non-member reads [] (RLS filters, nothing leaks)', async () => {
    expect(await f.tenant(X, (tx) => L.custodialSummary(tx, e, '2026-06-30'))).toEqual([]);
  });
  // Item 10: real estate is in balances and not in natureTotals; the card's liability is not a nature either.
  it('natureTotals sums nature accounts only: cash, marketable; not the house, not the card', async () => {
    const t = await f.tenant(V, (tx) => L.natureTotals(tx, e, '2026-06-30'));
    const get = (n: string) => t.find((x: any) => x.nature === n)?.book;
    expect(get('cash')).toBe('980.0000');
    expect(get('marketable')).toBe('2500.0000');
    expect(t.every((x: any) => ['cash', 'fixed_income', 'marketable', 'alternative'].includes(x.nature))).toBe(true);
    const total = t.reduce((a: bigint, x: any) => a + BigInt(x.book.replace('.', '')), 0n);
    expect(total).toBe(3480_0000n);
    const bal = await f.tenant(V, (tx) => L.balances(tx, e, '2026-06-30'));
    expect(bal.find((x: any) => x.accountId === house)?.balance).toBe('9000.0000');
    expect(rows(`SELECT nature_class IS NULL, custodial_account_id IS NULL, parent_id = '${acct(f.db, e, 'assets').id}' FROM public.ledger_account WHERE id = '${house}'`)).toEqual([['t', 't', 't']]);
  });
});
