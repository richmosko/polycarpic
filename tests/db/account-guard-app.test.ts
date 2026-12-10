// POLY-210g §10.2 (K1.5-K1.6, K4, K5): the rest of ledger_account_30_shape. R5 and R6 hold for every inserter (23514); P2, P4, P5, P6, P7 are the
// signed-in manager's branch (42501 with the row policy's own text). Each refusal has a passing case beside it; each case names its mutant.
// Replaces the three-shape pins of chart-custodial-shapes.test.ts (the seven wrong shapes are sorted there into still-wrong and now-admitted).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, expectRefused, fail, ledgerFixture, runAs, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { RLS, insApp, insSuper, plant } from './helpers/account';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const ent = () => entityOfType(f, O, 'trust');
const row = (sql: string) => must(sql, f.db).rows;
const custodial = (e: string, accountType: string): Promise<{ id: string }> => f.tenant(O, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank Y', accountType }));
const subOf = (cust: string) => row(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${cust}' ORDER BY number COLLATE "C" LIMIT 1`)[0]![0]!;
const CLOSED = /^ledger account .+ cannot sit under account .+$/;

describe('R5: no child under a custodial sub-account or a closed system account (every inserter)', () => {
  // Mutants: the check missing for one key; the check for poly_app only; a message other than the ruled one.
  it.each(['suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain'])('a child under %s is refused 23514 for the superuser and for a manager', async (key) => {
    const e = await ent();
    const p = acct(f.db, e, key);
    const cls = p.number.startsWith('1') ? 'asset' : p.number.startsWith('3') ? 'equity' : 'income';
    const o = { number: `${p.number}-001`, parent: p.id, cls, tag: key === 'st_gain' || key === 'lt_gain' ? 'ordinary_income' : undefined };
    expectRefused(insSuper(f.db, e, o), '23514', CLOSED, 'superuser');
    const x = await fail(insApp(f, O, e, o));
    expect([x.code, CLOSED.test(x.message)]).toEqual(['23514', true]);
  });
  it('a child under a custodial sub-account is refused 23514 for the superuser, poly_journal and a manager; a child of a hand-added asset passes', async () => {
    const e = await ent();
    const sub = subOf((await custodial(e, 'checking')).id);
    const o = { number: '1100-001-001', parent: sub, cls: 'asset' };
    expectRefused(insSuper(f.db, e, o), '23514', CLOSED, 'superuser');
    const j = runAs(f.db, 'poly_journal', `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${e}', '1100-001-001', 'x', 'asset', 'debit', 'USD', '${sub}');`);
    expectRefused(j, '23514', CLOSED, 'poly_journal');
    const x = await fail(insApp(f, O, e, o));
    expect([x.code, CLOSED.test(x.message)]).toEqual(['23514', true]);
    const house = plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    await insApp(f, O, e, { number: '1000-001-001', parent: house, cls: 'asset' });
  });
  // Mutant: the old refusal of anything but a card's custodial liability under Credit cards (withdrawn by the Principal, a6bd3d54).
  it('a hand-added liability under Credit cards passes: no custodial, nature or tag, a 2100-NNN number distinct from the card custodial\'s, postable, never the card\'s locked leg', async () => {
    const e = await ent();
    const card = await custodial(e, 'credit_card');
    const cc = acct(f.db, e, 'credit_cards');
    const id = await insApp(f, O, e, { number: '2100-002', parent: cc.id, cls: 'liability', name: 'Store card by hand' });
    expect(row(`SELECT coalesce(custodial_account_id::text, ''), coalesce(nature_class, ''), coalesce(tax_tag, ''), coalesce(system_key, ''), class, normal_side FROM public.ledger_account WHERE id = '${id}'`))
      .toEqual([['', '', '', '', 'liability', 'credit']]);
    const cardNo = row(`SELECT number FROM public.ledger_account WHERE custodial_account_id = '${card.id}'`)[0]![0];
    expect(cardNo).toBe('2100-001');
    expect('2100-002').not.toBe(cardNo);
    const post: any[] = await f.tenant(O, (tx) => L.postableAccounts(tx, e));
    expect(post.some((a) => a.id === id)).toBe(true);
    const legs: Map<string, string | null> = await f.tenant(O, (tx) => L.lockedLegAccounts(tx, e, [card.id]));
    expect(legs.get(card.id)).not.toBe(id);
    expect(legs.get(card.id)).toBe(row(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${card.id}'`)[0]![0]);
  });
  it('a card custodial still gets exactly one liability next to a hand-added one: a second liability on the same custodial is refused 23505', async () => {
    const e = await ent();
    const card = await custodial(e, 'credit_card');
    const cc = acct(f.db, e, 'credit_cards');
    await insApp(f, O, e, { number: '2100-002', parent: cc.id, cls: 'liability' });
    const r = insSuper(f.db, e, { number: '2100-003', parent: cc.id, cls: 'liability', cust: card.id });
    expectRefused(r, '23505', 'duplicate key value violates unique constraint "ledger_account_custodial_liability_key"');
  });
});

describe('R6: nature follows the place in the chart (every inserter)', () => {
  const NAT = /^ledger account .+ nature class does not match its place in the chart$/;
  // Mutants: nature unchecked; nature checked against the direct parent only; null nature allowed under a nature parent.
  it.each([
    ['a different nature than the nature parent under Cash', (e: string) => ({ number: '1100-001', parent: acct(f.db, e, 'cash').id, cls: 'asset', nature: 'marketable' })],
    ['no nature under Cash', (e: string) => ({ number: '1100-001', parent: acct(f.db, e, 'cash').id, cls: 'asset' })],
    ['a nature on a root asset', (e: string) => ({ number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset', nature: 'cash' })],
  ])('%s is refused 23514 for the superuser and for a manager', async (_l, mk) => {
    const e = await ent();
    expectRefused(insSuper(f.db, e, mk(e)), '23514', NAT, 'superuser');
    const x = await fail(insApp(f, O, e, mk(e)));
    expect([x.code, NAT.test(x.message)]).toEqual(['23514', true]);
  });
  it('a descendant of a nature-classed account must carry the same class; cash on hand and its child pass', async () => {
    const e = await ent();
    const cash = await insApp(f, O, e, { number: '1100-001', parent: acct(f.db, e, 'cash').id, cls: 'asset', nature: 'cash', name: 'Cash on hand' });
    expectRefused(insSuper(f.db, e, { number: '1100-001-001', parent: cash, cls: 'asset', nature: 'marketable' }), '23514', NAT, 'wrong class below');
    expectRefused(insSuper(f.db, e, { number: '1100-001-001', parent: cash, cls: 'asset' }), '23514', NAT, 'no class below');
    await insApp(f, O, e, { number: '1100-001-001', parent: cash, cls: 'asset', nature: 'cash', name: 'Safe' });
    // under a non-nature place: a boat under 1000 carries none
    await insApp(f, O, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset', name: 'Boat' });
  });
});

describe('P2, P4, P6: the manager-only refusals, 42501 with the row policy text', () => {
  it('P2: no new account anywhere under legacy_expenses; the same row under a category passes', async () => {
    const e = await ent();
    const living = acct(f.db, e, 'living_expense');
    const legacy = plant(f.db, e, { number: '7990', parent: living.id, key: 'legacy_expenses', name: 'Uncategorized expenses' });
    const x = await fail(insApp(f, O, e, { number: '7990-001', parent: legacy, tag: 'not_deductible' }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
    await insApp(f, O, e, { number: '7050', parent: living.id, tag: 'not_deductible' });
  });
  it('P4: no account under an inactive parent; reactivated, the same insert passes', async () => {
    const e = await ent();
    const house = await insApp(f, O, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${house}'`, f.db);
    const x = await fail(insApp(f, O, e, { number: '1000-001-001', parent: house, cls: 'asset' }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
    must(`UPDATE public.ledger_account SET inactive_at = NULL WHERE id = '${house}'`, f.db);
    await insApp(f, O, e, { number: '1000-001-001', parent: house, cls: 'asset' });
  });
  it('P6: a currency other than USD is refused; USD passes', async () => {
    const e = await ent();
    const assets = acct(f.db, e, 'assets').id;
    const x = await fail(insApp(f, O, e, { number: '1000-001', parent: assets, cls: 'asset', currency: 'EUR' }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
    await insApp(f, O, e, { number: '1000-001', parent: assets, cls: 'asset' });
  });
  it('a viewer inserting a perfectly valid hand-added asset gets exactly the row policy text', async () => {
    const x = await fail(insApp(f, ID.viewer, f.S.entity, { number: '1000-091', parent: acct(f.db, f.S.entity, 'assets').id, cls: 'asset' }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
  });
});

describe('P7: the number form outside the four groups is P-NNN', () => {
  // Mutants: a plain four-digit number admitted; a short or long suffix; a suffix of a different parent.
  it.each([['1001'], ['1000-1'], ['1000-0001'], ['1100-001']])('%s under the Assets root is refused', async (n) => {
    const e = await ent();
    const x = await fail(insApp(f, O, e, { number: n, parent: acct(f.db, e, 'assets').id, cls: 'asset' }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
  });
  it('1000-001 passes under Assets, 2000-001 under Liabilities, 3000-001 under Equity; a child takes the parent number plus -NNN', async () => {
    const e = await ent();
    await insApp(f, O, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    const loan = await insApp(f, O, e, { number: '2000-001', parent: acct(f.db, e, 'liabilities').id, cls: 'liability' });
    await insApp(f, O, e, { number: '3000-001', parent: acct(f.db, e, 'equity').id, cls: 'equity' });
    await insApp(f, O, e, { number: '2000-001-001', parent: loan, cls: 'liability', name: 'Payable' });
    const x = await fail(insApp(f, O, e, { number: '2000-002-001', parent: loan, cls: 'liability' }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
  });
});

describe('P5 (K4): a row naming a custodial keeps POLY-65 shape (a) exactly', () => {
  // The two shapes of the old seven that stay wrong. The other five moved: see chart-custodial-shapes.test.ts.
  it('a liability under Credit cards for a checking custodial, an expense with a custodial, and a cash account numbered off the P-NNN form are refused 42501', async () => {
    const e = await ent();
    const { id } = await custodial(e, 'checking');
    const cc = acct(f.db, e, 'credit_cards');
    for (const o of [
      { number: '2100-001', parent: cc.id, cls: 'liability', cust: id },
      { number: '6050', parent: acct(f.db, e, 'deductible_expense').id, cls: 'expense', cust: id, tag: 'charitable' },
      { number: '1105', parent: acct(f.db, e, 'cash').id, cls: 'asset', nature: 'cash', cust: id }, // not P-NNN: P5 alone refuses it (a tag here would be R4's refusal first)
    ]) {
      const x = await fail(insApp(f, O, e, o));
      expect([x.code, x.message], o.number).toEqual(['42501', RLS]);
    }
  });
});
