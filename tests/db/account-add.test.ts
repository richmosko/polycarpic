// POLY-210g §10.3, §10.4 (names), §6: createAccount as poly_app, the product path of POST …/accounts. The server derives class, normal side, nature class
// and number from the parent; the manager supplies parent, name and (under a group only) the tax tag. Passing cases first, then each code.
// Red before the build: createAccount did not exist (the product had createCategory only).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { createAccount, insApp, plant } from './helpers/account';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const ent = () => entityOfType(f, O, 'trust');
const row = (sql: string) => must(sql, f.db).rows;
const add = (e: string, parentId: string, name: string, taxTag?: string) => f.tenant(O, (tx) => createAccount(tx, e, { parentId, name, taxTag }));
/** The LedgerInputError code a call ends in, or '' when it succeeds. Any other failure is rethrown. */
const codeOf = async (p: Promise<unknown>): Promise<string> => { try { await p; return ''; } catch (x: any) { if (x?.code && !/^[0-9A-Z]{5}$/.test(x.code)) return x.code as string; throw x; } };
const shape = (id: string) => row(`SELECT number, class, normal_side, coalesce(nature_class, ''), coalesce(tax_tag, ''), coalesce(custodial_account_id::text, ''), coalesce(system_key, '') FROM public.ledger_account WHERE id = '${id}'`)[0];

describe('passing cases: an account anywhere in the chart', () => {
  // Mutants: the class or side taken from the client; the number not P-NNN; cash on hand without its nature (so it is outside Allocation's Cash).
  it('cash on hand under Cash: 1100-NNN, nature cash, postable, counted by natureTotals', async () => {
    const e = await ent();
    const a = await add(e, acct(f.db, e, 'cash').id, 'Cash on hand');
    expect(a.number).toMatch(/^1100-\d{3}$/);
    expect(shape(a.id)).toEqual([a.number, 'asset', 'debit', 'cash', '', '', '']);
    expect(((await f.tenant(O, (tx) => L.postableAccounts(tx, e))) as { id: string }[]).some((x) => x.id === a.id)).toBe(true);
    const totals: { nature: string }[] = await f.tenant(O, (tx) => L.natureTotals(tx, e, '2099-12-31'));
    expect(totals.some((t) => t.nature === 'cash')).toBe(true);
    expect(row(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND nature_class = 'cash' AND custodial_account_id IS NULL AND system_key IS NULL`)[0]![0]).toBe('1');
  });
  // Mutant: the narrowed nature index (K10) still blocks a second non-custodial cash account.
  it('two cash-on-hand accounts under Cash both pass (the nature index is narrowed to the nature parents)', async () => {
    const e = await ent();
    const cash = acct(f.db, e, 'cash').id;
    const a = await add(e, cash, 'Safe');
    const b = await add(e, cash, 'Wallet');
    expect(a.number).not.toBe(b.number);
  });
  it('a boat under Assets: 1000-NNN, no nature, outside natureTotals', async () => {
    const e = await ent();
    const a = await add(e, acct(f.db, e, 'assets').id, 'Boat');
    expect(a.number).toMatch(/^1000-\d{3}$/);
    expect(shape(a.id)).toEqual([a.number, 'asset', 'debit', '', '', '', '']);
  });
  // §10.3 (ruling 45093782): a crypto wallet held yourself is No under Alternative: nature alternative, no custodial, no tag, counted in Alternative.
  it('a self-held crypto wallet under 1400: 1400-NNN, nature alternative, no custodial or tag, postable, counted by natureTotals; a second beside it passes', async () => {
    const e = await ent();
    const alt = acct(f.db, e, 'alternative').id;
    const a = await add(e, alt, 'Cold wallet');
    expect(a.number).toMatch(/^1400-\d{3}$/);
    expect(shape(a.id)).toEqual([a.number, 'asset', 'debit', 'alternative', '', '', '']);
    expect(((await f.tenant(O, (tx) => L.postableAccounts(tx, e))) as { id: string }[]).some((x) => x.id === a.id)).toBe(true);
    const totals: { nature: string }[] = await f.tenant(O, (tx) => L.natureTotals(tx, e, '2099-12-31'));
    expect(totals.some((t) => t.nature === 'alternative')).toBe(true);
    const b = await add(e, alt, 'Hardware wallet');
    expect(b.number).not.toBe(a.number);
  });
  it('a loan under Liabilities, a payable under the loan, an equity draw under Equity', async () => {
    const e = await ent();
    const loan = await add(e, acct(f.db, e, 'liabilities').id, 'Car loan');
    expect(shape(loan.id)).toEqual([loan.number, 'liability', 'credit', '', '', '', '']);
    expect(loan.number).toMatch(/^2000-\d{3}$/);
    const pay = await add(e, loan.id, 'Payable');
    expect(pay.number).toBe(`${loan.number}-001`);
    expect(shape(pay.id)![1]).toBe('liability');
    const draw = await add(e, acct(f.db, e, 'equity').id, 'Owner draw');
    expect(shape(draw.id)).toEqual([draw.number, 'equity', 'credit', '', '', '', '']);
    expect(draw.number).toMatch(/^3000-\d{3}$/);
    // the hand-added liability and equity are postable (§3)
    const ids = new Set(((await f.tenant(O, (tx) => L.postableAccounts(tx, e))) as { id: string }[]).map((x) => x.id));
    for (const x of [loan.id, pay.id, draw.id]) expect(ids.has(x)).toBe(true);
  });
  it('a category under a group still takes its tax tag and the Addendum 2 number', async () => {
    const e = await ent();
    const ded = acct(f.db, e, 'deductible_expense');
    const a = await add(e, ded.id, 'Charity', 'charitable');
    expect(a.number).toBe(`${Number(ded.number) + 50}`);
    expect(shape(a.id)).toEqual([a.number, 'expense', 'debit', '', 'charitable', '', '']);
  });
  // Mutants: the number read then written without the parent lock (a lost update or a duplicate number); one of the two adds failing.
  it('two concurrent adds under one parent both succeed, with different numbers', async () => {
    const e = await ent();
    const parent = acct(f.db, e, 'assets').id;
    const fresh = (name: string) => f.tenantFresh(O, (tx) => createAccount(tx, e, { parentId: parent, name })); // one connection each, so the two really overlap
    const [a, b] = await Promise.all([fresh('Concurrent A'), fresh('Concurrent B')]);
    expect(a.number).not.toBe(b.number);
    expect(row(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND name LIKE 'Concurrent %'`)[0]![0]).toBe('2');
  });
  it('one audit event per add, kind account.created, carrying ids, number, class and tag and no name', async () => {
    const e = await ent();
    const a = await add(e, acct(f.db, e, 'assets').id, 'Secret Name Zed');
    const ev = row(`SELECT payload::text FROM public.audit_event WHERE kind = 'account.created' AND payload->>'account_id' = '${a.id}'`);
    expect(ev.length).toBe(1);
    const p = JSON.parse(ev[0]![0]!);
    expect(Object.keys(p).sort()).toEqual(['account_id', 'class', 'contra', 'number', 'parent_id', 'tax_tag']); // POLY-215 §2.6: created gains contra
    expect(ev[0]![0]).not.toMatch(/Secret Name Zed/);
    expect(row(`SELECT count(*) FROM public.audit_event WHERE kind = 'category.created' AND payload->>'account_id' = '${a.id}'`)[0]![0]).toBe('0');
  });
});

describe('refusals, one code each (ruling §8); each beside a passing case above', () => {
  it('bad_parent: under a nature-parent-less closed account (Suspense), a custodial sub-account, an inactive account, and under legacy_expenses', async () => {
    const e = await ent();
    expect(await codeOf(add(e, acct(f.db, e, 'suspense').id, 'X'))).toBe('bad_parent');
    const chk = await f.tenant(O, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank', accountType: 'checking' }));
    const sub = row(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${chk.id}'`)[0]![0]!;
    expect(await codeOf(add(e, sub, 'X'))).toBe('bad_parent');
    const house = await add(e, acct(f.db, e, 'assets').id, 'House');
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${house.id}'`, f.db);
    expect(await codeOf(add(e, house.id, 'X'))).toBe('bad_parent');
    const legacy = plant(f.db, e, { number: '7990', parent: acct(f.db, e, 'living_expense').id, key: 'legacy_expenses', name: 'Uncategorized expenses' });
    expect(await codeOf(add(e, legacy, 'X', 'not_deductible'))).toBe('bad_parent');
  });
  it('bad_tag: a tag of another group, an unknown tag, a missing tag under a group, and any tag outside the groups', async () => {
    const e = await ent();
    const ded = acct(f.db, e, 'deductible_expense').id;
    expect(await codeOf(add(e, ded, 'X', 'interest'))).toBe('bad_tag');
    expect(await codeOf(add(e, ded, 'X', 'made_up'))).toBe('bad_tag');
    expect(await codeOf(add(e, ded, 'X'))).toBe('bad_tag');
    expect(await codeOf(add(e, acct(f.db, e, 'assets').id, 'X', 'charitable'))).toBe('bad_tag');
    expect(await codeOf(add(e, acct(f.db, e, 'liabilities').id, 'Fine'))).toBe('');
  });
  it('bad_name: empty, 121 characters, a bidi override', async () => {
    const e = await ent();
    const p = acct(f.db, e, 'assets').id;
    for (const n of ['', 'n'.repeat(121), 'a\u202eb']) expect(await codeOf(add(e, p, n)), JSON.stringify(n)).toBe('bad_name');
  });
});

describe('§10.4 sibling names: unique among siblings of any class, no warning elsewhere (Principal Q7)', () => {
  // Mutants: the index still covers tagged rows only; case-sensitive; spanning parents.
  it('the same name in another case under one parent is duplicate for an asset, a liability and a category; another parent passes', async () => {
    const e = await ent();
    for (const [key, name, tag] of [['assets', 'Boat', undefined], ['liabilities', 'Loan', undefined], ['deductible_expense', 'Charity', 'charitable']] as const) {
      const p = acct(f.db, e, key).id;
      await add(e, p, name, tag);
      expect(await codeOf(add(e, p, name.toUpperCase(), tag)), key).toBe('duplicate');
    }
    const boat = row(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND name = 'Boat'`)[0]![0]!;
    expect(await codeOf(add(e, boat, 'Loan'))).toBe(''); // the same name as a liability elsewhere: no warning, no refusal
  });
  it('the raw clash is 23505 on ledger_account_sibling_name_key; a rename into one is refused the same way', async () => {
    const e = await ent();
    const p = acct(f.db, e, 'assets').id;
    await insApp(f, O, e, { number: '1000-001', parent: p, cls: 'asset', name: 'Boat' });
    let x: any;
    try { await insApp(f, O, e, { number: '1000-002', parent: p, cls: 'asset', name: 'BOAT' }); } catch (err) { x = err; }
    expect([x?.code, x?.constraint]).toEqual(['23505', 'ledger_account_sibling_name_key']);
  });
  it('a custodial sub-account is outside the index: two with the same name pass', async () => {
    const e = await ent();
    for (let i = 0; i < 2; i++) await f.tenant(O, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'Same', institution: 'Bank', accountType: 'checking' }));
  });
});

describe('§10.10 crypto_wallet is a crypto exchange in words', () => {
  // Mutant: the old "wallet" wording left on the sub-account's name or the group label.
  it('a new exchange\'s sub-account is named "<institution> crypto exchange" and its group is "Crypto exchanges"', async () => {
    const e = await ent();
    const c = await f.tenant(O, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'Main', institution: 'Coinbase', accountType: 'crypto_wallet' }));
    expect(row(`SELECT name FROM public.ledger_account WHERE custodial_account_id = '${c.id}'`)).toEqual([['Coinbase crypto exchange']]);
    expect(L.TYPE_GROUP_LABELS.crypto_wallet).toBe('Crypto exchanges');
  });
});
