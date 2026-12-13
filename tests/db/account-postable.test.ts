// POLY-210g §10.5, K2: the postable predicate, written three times and kept identical (ruling §3):
//   product   postableAccounts (packages/ledger/src/reads.ts)
//   imported  app.check_import_entry P1, through the real POST …/drafts/post
//   raw       journal_line_12_postable, through postEntry as poly_app (a non-imported entry)
// One table of kinds says what each place must answer. K2.3's parity: product == imported for every kind; raw differs only by the listed exceptions.
// Red today: hand-added liabilities, equity and cash on hand are refused everywhere; inactive_at does not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, fail, ledgerFixture, openSuper, postEntry, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { plant, plantBypass } from './helpers/account';
import { connect, disconnect } from './helpers/web-api';
import { credit, debit, handPost, legs, post, raw, rowRef, type World } from './helpers/posting';
import { fedWorld as apiWorld } from './helpers/feeds';

let f: LedgerFx;
let L: any;
let db: string;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); db = f.db; connect(db); }); // one database: the API world lives in the fixture's; connect points the helpers' @poly/db copy at it
afterAll(async () => { await f?.close(); await disconnect(); });

const NO_POST = /^journal line posts to account .+, which takes no postings$/;
type Kind = { name: string; make: (d: string, e: string) => string; product: boolean; imported: boolean; raw: boolean };
const K = (name: string, make: Kind['make'], product: boolean, imported: boolean, rawOk: boolean): Kind => ({ name, make, product, imported, raw: rawOk });
const key = (k: string) => (d: string, e: string) => acct(d, e, k).id;
const inactive = (d: string, id: string) => { must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${id}'`, d); return id; };
/** Every kind of account, with what each of the three places answers. */
const KINDS: Kind[] = [
  K('a tagged category', (d, e) => plant(d, e, { number: '6050', parent: acct(d, e, 'deductible_expense').id, tag: 'charitable' }), true, true, true),
  K('a parent category with a child', (d, e) => { const p = plant(d, e, { number: '6100', parent: acct(d, e, 'deductible_expense').id, tag: 'charitable' }); plant(d, e, { number: '6101', parent: p, tag: 'charitable' }); return p; }, true, true, true),
  K('a hand-added loan (liability)', (d, e) => plant(d, e, { number: '2000-001', parent: acct(d, e, 'liabilities').id, cls: 'liability' }), true, true, true),
  K('a hand-added liability under Credit cards', (d, e) => plant(d, e, { number: '2100-005', parent: acct(d, e, 'credit_cards').id, cls: 'liability' }), true, true, true),
  K('an owner draw (equity)', (d, e) => plant(d, e, { number: '3000-001', parent: acct(d, e, 'equity').id, cls: 'equity' }), true, true, true),
  K('cash on hand (nature cash, no custodial)', (d, e) => plant(d, e, { number: '1100-009', parent: acct(d, e, 'cash').id, cls: 'asset', nature: 'cash' }), true, true, true),
  K('a boat (asset under 1000)', (d, e) => plant(d, e, { number: '1000-001', parent: acct(d, e, 'assets').id, cls: 'asset' }), true, true, true),
  K('Suspense', key('suspense'), true, true, true),
  // Excluded kinds
  K('an inactive category', (d, e) => inactive(d, plant(d, e, { number: '6150', parent: acct(d, e, 'deductible_expense').id, tag: 'charitable' })), false, false, false),
  K('an inactive boat', (d, e) => inactive(d, plant(d, e, { number: '1000-002', parent: acct(d, e, 'assets').id, cls: 'asset' })), false, false, false),
  K('an untagged expense under a group (planted past the guard)', (d, e) => plantBypass(d, e, { number: '6200', parent: acct(d, e, 'deductible_expense').id, tag: null }), false, false, false),
  K('a nature parent (Cash)', key('cash'), false, false, false),
  K('a root (Assets)', key('assets'), false, false, false),
  K('a category group', key('deductible_expense'), false, false, false),
  K('legacy_expenses', (d, e) => plant(d, e, { number: '7990', parent: acct(d, e, 'living_expense').id, key: 'legacy_expenses', name: 'Uncategorized expenses' }), false, false, false),
  // POLY-216 (R-46 closed, ruling §2): these four were admitted by journal_line_12_postable for an UNMARKED entry. No unmarked entry exists any more
  // (journal_entry_marked), and a `manual` one is refused by L3 with the same text; so a raw postEntry here is refused (fixture change, qa-fixture-changes.md).
  K('Opening Balance Equity', key('opening_balance_equity'), false, false, false),
  K('Cash in Transit', key('cash_in_transit'), false, false, false),
  K('realized short-term gains', key('st_gain'), false, false, false),
  K('realized long-term gains', key('lt_gain'), false, false, false),
];

describe('the three places agree on every kind of account (K2.3)', () => {
  let e: string; let ids: Map<string, string>;
  let w: World; let wids: Map<string, string>;
  beforeAll(async () => {
    e = await entityOfType(f, ID.owner, 'trust');
    ids = new Map(KINDS.map((k) => [k.name, k.make(f.db, e)]));
    w = await apiWorld(db);
    wids = new Map(KINDS.map((k) => [k.name, k.make(db, w.e)]));
    const chk = await f.tenant(ID.owner, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank', accountType: 'checking' }));
    ids.set('a custodial sub-account', must(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${chk.id}'`, f.db).rows[0]![0]!);
  }, 120_000);
  const susp = () => acct(f.db, e, 'suspense').id;

  it('postableAccounts returns exactly the product kinds', async () => {
    const got = new Set(((await f.tenant(ID.owner, (tx) => L.postableAccounts(tx, e))) as { id: string }[]).map((a) => a.id));
    for (const k of KINDS) expect(got.has(ids.get(k.name)!), k.name).toBe(k.product);
    expect(got.has(ids.get('a custodial sub-account')!), 'a custodial sub-account').toBe(false);
  });
  it.each(KINDS.map((k) => [k.name, k] as const))('raw postEntry on %s: %s', async (_n, k) => {
    const id = ids.get(k.name)!;
    const go = () => f.tenant(ID.owner, (tx) => postEntry(f, tx, e, [{ account: id, amount: '1.0000' }, { account: susp(), amount: '-1.0000' }]));
    if (k.raw) await go();
    else { const x = await fail(go()); expect([x.code, NO_POST.test(x.message)], k.name).toEqual(['23514', true]); }
  });
  it.each(KINDS.map((k) => [k.name, k] as const))('an imported Post on %s commits only for the imported kinds', async (_n, k) => {
    const r = raw(w);
    const id = wids.get(k.name)!;
    const a = await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(id, '84.20')] });
    if (k.imported) expect(a.status, a.text).toBe(200);
    else expect([a.status, a.body?.code], a.text).toEqual([422, 'invalid_account']); // the product list answers first
  });
  // Mutant: the custodial sub-account is postable by raw line 12 but never by import or the product list (K11: nothing in this loop widens that).
  it('a custodial sub-account is not an imported Post target and not in the product list', async () => {
    const r = raw(w);
    const chk = await (async () => { const { custodialOf } = await import('./helpers/posting'); return custodialOf(db, w.e, w.manager.handle, 'checking'); })();
    expect(chk.account).toBeTruthy();
    const a = await post(w, w.manager, { rows: [rowRef(r)], lines: [credit(chk.account!, '84.20')] });
    expect([a.status, a.body?.code]).toEqual([422, 'invalid_account']);
  });
  // The imported-entry rule (P1 of check_import_entry) is the third place. The product list answers before it on the route, so it is reached by hand lines through poly_app:
  // no application gate runs, the database alone decides. Mutant: P1 admits an inactive or untagged account the list refuses.
  it.each(KINDS.map((k) => [k.name, k] as const))('hand lines on %s as an imported entry: P1 admits only the imported kinds', async (_n, k) => {
    const r = raw(w);
    const id = wids.get(k.name)!;
    const go = () => handPost(w, w.manager, [r], legs(w, r, id));
    if (k.imported) await go();
    else { const x = await go().then(() => null, (e: any) => ({ code: String(e.code ?? e.cause?.code), message: String(e.cause?.message ?? e.message) })); expect([x?.code, NO_POST.test(x?.message ?? '')], k.name).toEqual(['23514', true]); }
  });
});

describe('the postable rule on the database line: the five exempt system keys and the untagged branch', () => {
  // Mutant: the untagged-root branch removed from journal_line_12_postable (K2: remove it and this must fail on its own assertion).
  it('a non-imported line on an untagged account under a category group is refused 23514 even though the account has no system_key', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    const bad = plantBypass(f.db, e, { number: '6200', parent: acct(f.db, e, 'deductible_expense').id, tag: null });
    const x = await fail(f.tenant(ID.owner, (tx) => postEntry(f, tx, e, [{ account: bad, amount: '1.0000' }, { account: acct(f.db, e, 'suspense').id, amount: '-1.0000' }])));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(NO_POST);
  });
  it('the superuser (any inserter) is refused on an inactive account the same way, with the same text', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    const cat = inactive(f.db, plant(f.db, e, { number: '6050', parent: acct(f.db, e, 'deductible_expense').id, tag: 'charitable' }));
    const tx = await openSuper(f.db, ID.owner);
    try {
      const entry = (await tx.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'x', 'manual') RETURNING id`, [e]))[0].id;
      let msg = '';
      try { await tx.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [entry, e, cat]); } catch (x: any) { msg = `${x.code}:${x.message}`; }
      expect(msg).toMatch(/^23514:journal line posts to account .+, which takes no postings$/);
    } finally { await tx.end(); }
  });
});

describe('the reversal exemption covers the inactive and untagged cases; a replacement does not (ruling §3)', () => {
  const stage = async (how: 'inactive' | 'untagged') => {
    const e = await entityOfType(f, ID.owner, 'trust');
    const cat = plant(f.db, e, { number: '6050', parent: acct(f.db, e, 'deductible_expense').id, tag: 'charitable' });
    const susp = acct(f.db, e, 'suspense').id;
    const original = await f.tenant(ID.owner, (tx) => postEntry(f, tx, e, [{ account: cat, amount: '1.0000' }, { account: susp, amount: '-1.0000' }]));
    if (how === 'inactive') inactive(f.db, cat);
    else must(`UPDATE public.ledger_account SET tax_tag = NULL WHERE id = '${cat}'`, f.db); // an old row that lost its tag: the superuser plants what the app cannot
    return { e, cat, susp, original };
  };
  describe.each(['inactive', 'untagged'] as const)('on an account that is now %s', (how) => {
    it('a reversal of the old entry commits', async () => {
      const { original } = await stage(how);
      const r: any = await f.tenant(ID.owner, (tx) => L.correctEntry(tx, original, null));
      expect(r.reversal.reversesEntryId).toBe(original);
    });
    it('a new entry is refused 23514, and so is a replacement', async () => {
      const { e, cat, susp, original } = await stage(how);
      const x = await fail(f.tenant(ID.owner, (tx) => postEntry(f, tx, e, [{ account: cat, amount: '1.0000' }, { account: susp, amount: '-1.0000' }])));
      expect([x.code, NO_POST.test(x.message)]).toEqual(['23514', true]);
      const y = await fail(f.tenant(ID.owner, (tx) => L.correctEntry(tx, original, { sourceRef: 'manual', postingDate: '2026-01-15', description: 'again', lines: [
        { accountId: cat, currency: 'USD', nativeAmount: '1.0000', baseAmount: '1.0000' }, { accountId: susp, currency: 'USD', nativeAmount: '-1.0000', baseAmount: '-1.0000' }] })));
      expect([y.code, NO_POST.test(y.message)]).toEqual(['23514', true]);
    });
  });
});
