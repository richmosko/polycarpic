// POLY-65f row 5b: Addendum 6, what the shape guard admits and the existing insert paths that must keep working (§10.4).
// Passing cases run as poly_app through the product functions of packages/ledger/src/custodial.ts; the seven wrong shapes are
// refused 42501 with the row policy's text, each as raw poly_app SQL. Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, fail, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const RLS = 'new row violates row-level security policy for table "ledger_account"';
const rows = (sql: string) => must(sql, f.db).rows;
const ent = () => entityOfType(f, O, 'business');
const mk = (e: string, accountType: string): Promise<{ id: string }> => f.tenant(O, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank Y', accountType }));
const numbersOf = (cust: string) => rows(`SELECT number FROM public.ledger_account WHERE custodial_account_id = '${cust}' ORDER BY number COLLATE "C"`).map((r) => r[0]);
/** A bare poly_app INSERT of a ledger account with exactly these columns. */
const raw = (e: string, o: { number: string; cls: string; side: string; parent: string; nature?: string; cust?: string; tag?: string }) => f.tenant(O, async (tx) => {
  const cols = ['entity_id', 'number', 'name', 'class', 'normal_side', 'currency', 'parent_id']; const v: unknown[] = [e, o.number, `qa ${o.number}`, o.cls, o.side, 'USD', o.parent];
  for (const [c, x] of [['nature_class', o.nature], ['custodial_account_id', o.cust], ['tax_tag', o.tag]] as const) if (x) { cols.push(c); v.push(x); }
  return f.q(tx, `INSERT INTO public.ledger_account (${cols.join(', ')}) VALUES (${v.map((_, i) => `$${i + 1}`).join(', ')})`, v);
});

describe('(b) other asset: createOtherAsset', () => {
  // Mutant: the guard rejects the path (every property create 42501s), or numbers it the old 1-NNN.
  it('twice gives 1000-001 and 1000-002 under the assets root, no nature, no custodial, no tag, null system_key', async () => {
    const e = await ent();
    const a = await f.tenant(O, (tx) => L.createOtherAsset(tx, e, 'House on Elm'));
    const b = await f.tenant(O, (tx) => L.createOtherAsset(tx, e, 'Cabin'));
    expect(rows(`SELECT number, class, coalesce(nature_class,''), coalesce(custodial_account_id::text,''), coalesce(tax_tag,''), coalesce(system_key,''), parent_id = '${acct(f.db, e, 'assets').id}'
      FROM public.ledger_account WHERE id IN ('${a}', '${b}') ORDER BY number`)).toEqual([['1000-001', 'asset', '', '', '', '', 't'], ['1000-002', 'asset', '', '', '', '', 't']]);
  });
});

describe('(a) custodial sub-accounts: createCustodialAccount and subAccountFor', () => {
  // Mutants: a type's account under the wrong parent or class; the card's liability refused; a tax authority getting an account.
  it.each([
    ['checking', ['1100-001']], ['savings', ['1100-001']], ['brokerage', ['1100-001']], ['crypto_wallet', ['1400-001']], ['credit_card', ['2100-001']], ['tax_authority', []],
  ])('%s gets %j', async (type, want) => {
    const e = await ent();
    const { id } = await mk(e, type as string);
    expect(numbersOf(id)).toEqual(want);
  });
  it('subAccountFor gives 1200-NNN for fixed_income and 1300-NNN for marketable', async () => {
    const e = await ent();
    const { id } = await mk(e, 'brokerage');
    const fi = await f.tenant(O, (tx) => L.subAccountFor(tx, id, 'fixed_income'));
    const mkt = await f.tenant(O, (tx) => L.subAccountFor(tx, id, 'marketable'));
    expect(rows(`SELECT number FROM public.ledger_account WHERE id IN ('${fi}', '${mkt}') ORDER BY number`).map((r) => r[0])).toEqual(['1200-001', '1300-001']);
  });
});

describe('the seven wrong shapes of POLY-65 Addendum 6, sorted by POLY-210 (ruling §2, §10.2)', () => {
  // Still wrong, 42501 with the row policy text (P5, K4): shapes 4 and 5. Newly admitted: shape 3 (a hand-added liability under Credit cards, account-guard-app).
  // Now wrong for a different reason, 23514 for every inserter: shapes 1 and 2 (R6 nature), 6 (R4 tag), 7 (R5 closed parent).
  const refused = async (label: string, fn: () => Promise<unknown>) => {
    const x = await fail(fn());
    expect([x.code, x.message], label).toEqual(['42501', RLS]);
  };
  const refused23514 = async (label: string, fn: () => Promise<unknown>, msg: RegExp) => {
    const x = await fail(fn());
    expect(x.code, label).toBe('23514');
    expect(x.message, label).toMatch(msg);
  };
  it('shape 1, an asset with no custodial and no nature under a nature parent: refused 23514 (R6)', async () => {
    const e = await ent();
    await refused23514('shape 1', () => raw(e, { number: '1100-001', cls: 'asset', side: 'debit', parent: acct(f.db, e, 'cash').id }), /^ledger account .+ nature class does not match its place in the chart$/);
  });
  it('shape 2, an asset under 1000 with a nature class and no custodial: refused 23514 (R6)', async () => {
    const e = await ent();
    await refused23514('shape 2', () => raw(e, { number: '1000-001', cls: 'asset', side: 'debit', parent: acct(f.db, e, 'assets').id, nature: 'cash' }), /^ledger account .+ nature class does not match its place in the chart$/);
  });
  it('shape 3, a liability with no custodial under Credit cards, is now admitted (the Principal, a6bd3d54)', async () => {
    const e = await ent();
    await raw(e, { number: '2100-001', cls: 'liability', side: 'credit', parent: acct(f.db, e, 'credit_cards').id });
  });
  it('shape 4, a liability under 2100 for a checking custodial: still refused 42501', async () => {
    const e = await ent();
    const { id } = await mk(e, 'checking');
    await refused('shape 4', () => raw(e, { number: '2100-001', cls: 'liability', side: 'credit', parent: acct(f.db, e, 'credit_cards').id, cust: id }));
  });
  it('shape 5, an expense with a custodial: still refused 42501', async () => {
    const e = await ent();
    const { id } = await mk(e, 'checking');
    const g = acct(f.db, e, 'deductible_expense');
    await refused('shape 5', () => raw(e, { number: `${Number(g.number) + 50}`, cls: 'expense', side: 'debit', parent: g.id, cust: id, tag: 'charitable' }));
  });
  it('shape 6, an asset carrying a tax tag: refused 23514 (R4)', async () => {
    const e = await ent();
    await refused23514('shape 6', () => raw(e, { number: '1000-001', cls: 'asset', side: 'debit', parent: acct(f.db, e, 'assets').id, tag: 'charitable' }), /^ledger account .+ tax tag charitable does not belong to its group$/);
  });
  it('shape 7, an asset under 1500 (Cash in Transit): refused 23514 (R5)', async () => {
    const e = await ent();
    await refused23514('shape 7', () => raw(e, { number: '1500-001', cls: 'asset', side: 'debit', parent: acct(f.db, e, 'cash_in_transit').id }), /^ledger account .+ cannot sit under account .+$/);
  });
  // The passing case for the raw route: the same statement shape with the right columns is accepted (a marketable sub-account of a brokerage).
  it('the same raw statement with the right shape passes: nature marketable, brokerage custodial, parent marketable, 1300-001', async () => {
    const e = await ent();
    const { id } = await mk(e, 'brokerage');
    await raw(e, { number: '1300-001', cls: 'asset', side: 'debit', parent: acct(f.db, e, 'marketable').id, nature: 'marketable', cust: id });
    expect(numbersOf(id)).toEqual(['1100-001', '1300-001']);
  });
});
