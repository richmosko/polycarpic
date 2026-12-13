// POLY-65f row 6: postable accounts (ruling §6, Addendum 1(b)) and the database's postability checks (Addendum 2 P1; S12, S24).
// Two layers, tested apart: the product read postableAccounts, and journal_line_12_postable at the database for every inserter.
// Lines go in through the caller's own role (poly_app) as postEntry does; the superuser plants and reads. Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, fail, ledgerFixture, openSuper, postEntry, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { createCategory } from './helpers/chart-product';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const NO_POST = /^journal line posts to account .+, which takes no postings$/;
const world = async () => {
  const e = await entityOfType(f, O, 'trust');
  const cat = await f.tenant(O, (tx) => createCategory(tx, e, { parentId: acct(f.db, e, 'deductible_expense').id, name: 'Charity', taxTag: 'charitable' }));
  return { e, cat: cat.id, susp: acct(f.db, e, 'suspense').id };
};
/** Post +1 to `a` and -1 to `b`, as poly_app, one statement per line (the immediate trigger fires per line). */
const pair = (e: string, a: string, b: string) => f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a, amount: '1.0000' }, { account: b, amount: '-1.0000' }]));

describe('postableAccounts (§6)', () => {
  const list = async (e: string) => (await f.tenant(O, (tx) => L.postableAccounts(tx, e))) as { id: string; number: string; taxTag?: string | null }[];
  // Mutants: roots/groups in the list (the old '1','15' literals no longer match 4-digit numbers); gains, legacy, cash in transit admitted.
  it('excludes the roots, the groups, the nature parents, st_gain, lt_gain, Cash in Transit, equity and liabilities', async () => {
    const { e } = await world();
    const ids = new Set((await list(e)).map((a) => a.id));
    for (const k of ['assets', 'cash', 'fixed_income', 'marketable', 'alternative', 'cash_in_transit', 'liabilities', 'credit_cards', 'equity', 'opening_balance_equity', 'income', 'st_gain', 'lt_gain', 'investment_expense', 'deductible_expense', 'living_expense'])
      expect(ids.has(acct(f.db, e, k).id), k).toBe(false);
  });
  // Mutant: Suspense lost with the literals; a category missing.
  it('includes Suspense and every category, with number and taxTag', async () => {
    const { e, cat, susp } = await world();
    const got = await list(e);
    expect(got.find((a) => a.id === susp)).toBeTruthy();
    const c = got.find((a) => a.id === cat)!;
    expect(c.number).toBe('6050');
    expect(c.taxTag).toBe('charitable');
  });
  // Addendum 1(b): a category never becomes unpostable because it gains a child; and an other asset (1000-NNN) is postable.
  it('a parent category stays postable once it has a child; a custodial sub-account and an other asset: only the other asset', async () => {
    const { e, cat } = await world();
    await f.tenant(O, (tx) => createCategory(tx, e, { parentId: cat, name: 'Child', taxTag: 'charitable' }));
    const house: string = await f.tenant(O, (tx) => L.createOtherAsset(tx, e, 'House'));
    const chk = await f.tenant(O, (tx): Promise<{ id: string }> => L.createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank', accountType: 'checking' }));
    const sub = must(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${chk.id}'`, f.db).rows[0]![0]!;
    const ids = new Set((await list(e)).map((a) => a.id));
    expect(ids.has(cat)).toBe(true);
    expect(ids.has(house)).toBe(true);
    expect(ids.has(sub)).toBe(false);
  });
  // Mutant: legacy_expenses (7990) left postable.
  it('legacy_expenses is excluded (a row carrying that system_key)', async () => {
    const { e } = await world();
    const g = acct(f.db, e, 'living_expense');
    const id = must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, system_key) VALUES ('${e}', '7990', 'Uncategorized expenses', 'expense', 'debit', 'USD', '${g.id}', 'legacy_expenses') RETURNING id`, f.db).rows[0]![0]!;
    expect((await list(e)).some((a) => a.id === id)).toBe(false);
  });
});

describe('P1: journal_line_12_postable (every inserter)', () => {
  // Mutants: the trigger absent; the allowlist wrong in either direction; the message other than the ruled text.
  it.each(['assets', 'cash', 'credit_cards', 'equity', 'income', 'investment_expense', 'deductible_expense', 'living_expense'])('a line on %s is refused 23514 with the ruled text', async (key) => {
    const { e, susp } = await world();
    const x = await fail(pair(e, acct(f.db, e, key).id, susp));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(NO_POST);
  });
  it('a manual entry on suspense (the one system account a hand line may use) commits', async () => {
    const { e, cat } = await world();
    await pair(e, acct(f.db, e, 'suspense').id, cat);
  });
  // POLY-216 (R-46 closed): the other four were admitted for an unmarked entry, which the database no longer takes; a `manual` entry on them is refused (L3).
  it.each(['cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain'])('a manual entry on %s is refused 23514 with the ruled text', async (key) => {
    const { e, cat } = await world();
    const x = await fail(pair(e, acct(f.db, e, key).id, cat));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(NO_POST);
  });
  it('a line on a category commits (the passing case beside every refusal)', async () => {
    const { e, cat, susp } = await world();
    await pair(e, cat, susp);
  });
  // The nothing-written half: a refused line leaves no entry behind (the whole transaction rolled back).
  it('a refused line writes nothing: the entry count is unchanged', async () => {
    const { e, susp } = await world();
    const before = Number(must(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`, f.db).rows[0]![0]);
    await fail(pair(e, acct(f.db, e, 'income').id, susp));
    expect(Number(must(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`, f.db).rows[0]![0])).toBe(before);
  });
  // The superuser path (the lot engine, any inserter): the same refusal, not only for poly_app.
  it('the superuser is refused on a root the same way', async () => {
    const { e } = await world();
    const tx = await openSuper(f.db, O);
    try {
      const entry = (await tx.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'x', 'manual') RETURNING id`, [e]))[0].id;
      let msg = '';
      try { await tx.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [entry, e, acct(f.db, e, 'income').id]); } catch (x: any) { msg = `${x.code}:${x.message}`; }
      expect(msg).toMatch(/^23514:journal line posts to account .+, which takes no postings$/);
    } finally { await tx.end(); }
  });
  // Pins (S24): the triggers' catalog state; shown red by a planted DISABLE.
  it('journal_line_12_postable is ENABLE ALWAYS (BEFORE INSERT); journal_entry_30_mirror is deferred and ENABLE ALWAYS', () => {
    expect(must(`SELECT tgenabled, (tgtype & 2) <> 0, (tgtype & 4) <> 0 FROM pg_trigger WHERE tgrelid = 'public.journal_line'::regclass AND tgname = 'journal_line_12_postable'`, f.db).rows).toEqual([['A', 't', 't']]);
    expect(must(`SELECT tgenabled, tgdeferrable, tginitdeferred FROM pg_trigger WHERE tgrelid = 'public.journal_entry'::regclass AND tgname = 'journal_entry_30_mirror'`, f.db).rows).toEqual([['A', 't', 't']]);
  });
});

describe('S24: the reversal exemption is narrow', () => {
  /** A category the entry posted to, then made unpostable the way an old root is: a system_key the product no longer posts to. */
  const legacy = async () => {
    const { e, cat, susp } = await world();
    const original = await pair(e, cat, susp);
    must(`UPDATE public.ledger_account SET system_key = 'legacy_expenses' WHERE id = '${cat}'`, f.db);
    return { e, cat, susp, original };
  };
  // Mutant: no exemption, so an entry posted to an old root or to legacy_expenses can never be corrected.
  it('a reversal of an entry on an account that is now unpostable commits', async () => {
    const { original } = await legacy();
    const r: any = await f.tenant(O, (tx) => L.correctEntry(tx, original, null));
    expect(r.reversal.reversesEntryId).toBe(original);
  });
  // Mutant: the exemption keyed on anything but reverses_entry_id: a new entry with no reverses link is refused.
  it('a NEW entry on that account is refused 23514', async () => {
    const { e, cat, susp } = await legacy();
    const x = await fail(pair(e, cat, susp));
    expect([x.code]).toEqual(['23514']);
    expect(x.message).toMatch(NO_POST);
  });
  // Mutant: a replacing entry exempt as well.
  it('a replacing entry with a line on that account is refused 23514', async () => {
    const { e, cat, susp, original } = await legacy();
    const x = await fail(f.tenant(O, (tx) => L.correctEntry(tx, original, { sourceRef: 'manual', postingDate: '2026-01-15', description: 'again', lines: [
      { accountId: cat, currency: 'USD', nativeAmount: '1.0000', baseAmount: '1.0000' }, { accountId: susp, currency: 'USD', nativeAmount: '-1.0000', baseAmount: '-1.0000' }] })));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(NO_POST);
  });
  // The test that pins the exemption: the MIRROR, not the exemption, decides. A reversal putting a different amount on the account is refused at commit.
  it('a reversal whose lines put a different amount on the account is refused at commit 23514 "journal entry % does not mirror %"', async () => {
    const { e, cat, susp, original } = await legacy();
    const x = await fail(f.tenant(O, async (tx) => {
      const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id) VALUES ($1, '2026-01-15', 'rev', $2) RETURNING id`, [e, original]))[0].id as string;
      await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', -5, -5), ($1, $2, 2, $4, 'USD', 5, 5)`, [id, e, cat, susp]);
    }));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(/^journal entry .+ does not mirror .+$/);
  });
});
