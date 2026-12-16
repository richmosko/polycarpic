// POLY-215d: the insert-time contra rules (ruling §1, §2.1-2.4, §2.7, §3 createAccount; §7 A1, A10, A11, A12; seceng S3, S4, S8 @ f48c8a16).
// Texts and codes are the ruling's, never a build's. Every refusal has a passing twin. Each case names its mutant.
// Red until migration 0059: the `contra` column, the two CHECKs, R2's new form, R7 and R8 do not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ID, expectRefused, fail, ledgerFixture, runAs, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { createAccount, insApp, insSuper, plant, type Ins } from './helpers/account';
import { must } from './helpers/pg';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });
const O = ID.owner;

const R2 = /^ledger account .+ normal side does not follow its class$/;
const R7 = /^ledger account .+ is under a contra account and must be contra too$/;
const R8 = /^ledger account .+ is a custodial account and cannot be contra$/;
const CHECK_LA = 'new row for relation "ledger_account" violates check constraint "ledger_account_side_check"';
const CHECK_TPL = 'new row for relation "chart_template_account" violates check constraint "chart_template_account_side_check"';

const row = (id: string) => must(`SELECT class, normal_side, contra::text FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0];
const world = async () => {
  const e = await entityOfType(f, O, 'trust');
  return { e, assets: acct(f.db, e, 'assets'), liab: acct(f.db, e, 'liabilities'), eq: acct(f.db, e, 'equity'), ded: acct(f.db, e, 'deductible_expense'), inc: acct(f.db, e, 'income'), cash: acct(f.db, e, 'cash') };
};
type W = Awaited<ReturnType<typeof world>>;

/** One plain-child shape per class: [label, class, contra side, row builder]. The contra side is the class's flipped (ruling §1). */
const CLASSES: [string, string, 'debit' | 'credit', (w: W, o: Partial<Ins>) => Ins][] = [
  ['a contra asset (accumulated depreciation)', 'asset', 'credit', (w, o) => ({ number: '1000-001', parent: w.assets.id, cls: 'asset', ...o })],
  ['a contra liability (discount on a loan)', 'liability', 'debit', (w, o) => ({ number: '2000-001', parent: w.liab.id, cls: 'liability', ...o })],
  ['a contra equity (owner draws)', 'equity', 'debit', (w, o) => ({ number: '3000-001', parent: w.eq.id, cls: 'equity', ...o })],
  ['a contra income (sales returns)', 'income', 'debit', (w, o) => ({ number: '4050', parent: w.inc.id, cls: 'income', tag: 'ordinary_income', ...o })],
  ['a contra expense (reimbursements)', 'expense', 'credit', (w, o) => ({ number: '6050', parent: w.ded.id, cls: 'expense', tag: 'charitable', ...o })],
];
const flip = (s: 'debit' | 'credit') => (s === 'debit' ? 'credit' : 'debit');

describe.each(CLASSES)('%s (A1: raw INSERT as poly_app and as the superuser)', (_l, cls, side, mk) => {
  // Mutants: the CHECK admits only asset/equity; R2 left in its 0054 form (class side only); poly_app lacking INSERT (contra).
  it(`contra = true with side ${side} is admitted for a manager (poly_app) and stored as such`, async () => {
    const w = await world();
    const id = await insApp(f, O, w.e, mk(w, { contra: true, side }));
    expect(row(id)).toEqual([cls, side, 'true']);
  });
  it(`contra = true with side ${side} is admitted for the superuser`, async () => {
    const w = await world();
    const r = insSuper(f.db, w.e, mk(w, { contra: true, side }));
    expect(r.ok, r.err).toBe(true);
  });
  // Mutant: R2 that ignores the flag (a contra row on its class's side passes).
  it(`contra = true on the class side (${flip(side)}) is refused 23514 by R2, for poly_app and the superuser`, async () => {
    const w = await world();
    const x = await fail(insApp(f, O, w.e, mk(w, { contra: true, side: flip(side) })));
    expect([x.code, x.message.match(R2) !== null]).toEqual(['23514', true]);
    expectRefused(insSuper(f.db, w.e, mk(w, { contra: true, side: flip(side) })), '23514', R2);
  });
  // Mutant: R2 that admits either side (a plain row off its class side passes).
  it(`contra = false with side ${side} is refused 23514 by R2, for poly_app and the superuser`, async () => {
    const w = await world();
    const x = await fail(insApp(f, O, w.e, mk(w, { contra: false, side })));
    expect([x.code, x.message.match(R2) !== null]).toEqual(['23514', true]);
    expectRefused(insSuper(f.db, w.e, mk(w, { contra: false, side })), '23514', R2);
  });
});

describe('A1 through the product path: createAccount with contra', () => {
  // Mutants: createAccount ignores `contra`; stores the flag but the class side; derives the side from the class alone.
  it.each([
    ['assets', 'asset', 'credit', undefined], ['liabilities', 'liability', 'debit', undefined], ['equity', 'equity', 'debit', undefined],
    ['income', 'income', 'debit', 'ordinary_income'], ['deductible_expense', 'expense', 'credit', 'charitable'],
  ] as const)('under %s, contra: true stores class %s, side %s, contra true', async (key, cls, side, taxTag) => {
    const w = await world();
    const { id } = await f.tenant(O, (tx) => createAccount(tx, w.e, { parentId: acct(f.db, w.e, key).id, name: `Contra ${key}`, contra: true, ...(taxTag ? { taxTag } : {}) }));
    expect(row(id)).toEqual([cls, side, 'true']);
  });
  it('contra omitted or false stores a plain account on its class side', async () => {
    const w = await world();
    const a = await f.tenant(O, (tx) => createAccount(tx, w.e, { parentId: w.assets.id, name: 'Boat' }));
    const b = await f.tenant(O, (tx) => createAccount(tx, w.e, { parentId: w.eq.id, name: 'Capital', contra: false }));
    expect([row(a.id), row(b.id)]).toEqual([['asset', 'debit', 'false'], ['equity', 'credit', 'false']]);
  });
});

describe('A11 / R7: a sub-account of a contra account is contra', () => {
  const parent = async (w: W) => plant(f.db, w.e, { number: '1000-001', parent: w.assets.id, cls: 'asset', contra: true });
  // Mutant: createAccount stores what the client sent under a contra parent.
  it('createAccount with contra: false under a contra parent stores contra = true, side credit', async () => {
    const w = await world();
    const p = await parent(w);
    const { id } = await f.tenant(O, (tx) => createAccount(tx, w.e, { parentId: p, name: 'Boat depreciation', contra: false }));
    expect(row(id)).toEqual(['asset', 'credit', 'true']);
    const { id: id2 } = await f.tenant(O, (tx) => createAccount(tx, w.e, { parentId: p, name: 'Car depreciation' }));
    expect(row(id2)).toEqual(['asset', 'credit', 'true']);
  });
  // Mutants: R7 missing (the API alone enforces it); R7 in the poly_app branch only.
  it('a raw plain child under a contra parent is refused 23514 by R7, for poly_app and the superuser; a contra child passes', async () => {
    const w = await world();
    const p = await parent(w);
    const plain: Ins = { number: '1000-001-001', parent: p, cls: 'asset', contra: false, side: 'debit' };
    const x = await fail(insApp(f, O, w.e, plain));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(R7);
    expectRefused(insSuper(f.db, w.e, plain), '23514', R7);
    expectRefused(insSuper(f.db, w.e, { ...plain, contra: undefined }), '23514', R7); // the column left to its default false
    await insApp(f, O, w.e, { number: '1000-001-001', parent: p, cls: 'asset', contra: true });
    const ok = insSuper(f.db, w.e, { number: '1000-001-002', parent: p, cls: 'asset', contra: true });
    expect(ok.ok, ok.err).toBe(true);
  });
  // A plain parent constrains nothing: a contra child under a plain parent is the ordinary case.
  it('a contra child under a plain parent passes (R7 is one-way)', async () => {
    const w = await world();
    const p = plant(f.db, w.e, { number: '1000-001', parent: w.assets.id, cls: 'asset' });
    const ok = insSuper(f.db, w.e, { number: '1000-001-001', parent: p, cls: 'asset', contra: true });
    expect(ok.ok, ok.err).toBe(true);
  });
});

describe('A12 / S3 / R8: a custodial account is never contra (every inserter)', () => {
  const custodialCash = async (e: string) => {
    const { id } = await f.tenant(O, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'R8 Checking', institution: 'Bank Y', accountType: 'checking' }));
    return id as string;
  };
  // Mutants: R8 moved into the poly_app branch (the superuser stores the row); R8 dropped (poly_app gets P5's 42501, the superuser stores it).
  it('a raw poly_app INSERT of a custodial sub-account with contra = true and a consistent side ends in R8\'s 23514 text, not 42501', async () => {
    const w = await world();
    const cust = await custodialCash(w.e);
    const x = await fail(insApp(f, O, w.e, { number: `${w.cash.number}-077`, parent: w.cash.id, cls: 'asset', nature: 'cash', cust, contra: true, side: 'credit' }));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(R8);
  });
  it('the same row as the superuser ends in R8\'s text', async () => {
    const w = await world();
    const cust = await custodialCash(w.e);
    expectRefused(insSuper(f.db, w.e, { number: `${w.cash.number}-077`, parent: w.cash.id, cls: 'asset', nature: 'cash', cust, contra: true, side: 'credit' }), '23514', R8);
  });
});

describe('S4 / A10: the CHECKs bind every role on both tables', () => {
  // Mutant: ledger_account_side_check missing (the shape guard alone covers INSERT; UPDATE is open to the table owner).
  it('as the superuser, UPDATE normal_side = credit on a plain asset is refused 23514 on ledger_account_side_check', async () => {
    const w = await world();
    const id = plant(f.db, w.e, { number: '1000-001', parent: w.assets.id, cls: 'asset' });
    expectRefused(runAs(f.db, null, `UPDATE public.ledger_account SET normal_side = 'credit' WHERE id = '${id}';`), '23514', CHECK_LA);
    expect(row(id)).toEqual(['asset', 'debit', 'false']);
  });
  // Mutant: the CHECK missing, so a flip with the contra trigger off leaves the side behind.
  it('as the superuser with _46 disabled in the transaction, SET contra = true on a plain asset is refused by the CHECK', async () => {
    const w = await world();
    const id = plant(f.db, w.e, { number: '1000-001', parent: w.assets.id, cls: 'asset' });
    expectRefused(runAs(f.db, null, `BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_46_contra;
      UPDATE public.ledger_account SET contra = true WHERE id = '${id}';
      ROLLBACK;`), '23514', CHECK_LA);
    expect(must(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'ledger_account_46_contra'`, f.db).rows).toEqual([['A']]);
  });
  // Mutant: chart_template_account_side_check missing (a bad template row is caught only at apply, A10).
  it('a chart_template_account row, asset, contra = false, credit is refused 23514 on chart_template_account_side_check at INSERT', () => {
    expectRefused(runAs(f.db, null, `BEGIN; INSERT INTO public.chart_template (key) VALUES ('qa_contra_bad');
      INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, contra) VALUES ('qa_contra_bad', '1000-001', 'Bad', '1000', 'asset', 'credit', false);
      ROLLBACK;`), '23514', CHECK_TPL);
    expectRefused(runAs(f.db, null, `BEGIN; INSERT INTO public.chart_template (key) VALUES ('qa_contra_bad2');
      INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, contra) VALUES ('qa_contra_bad2', '1000-001', 'Bad', '1000', 'asset', 'debit', true);
      ROLLBACK;`), '23514', CHECK_TPL);
  });
  // Mutant: apply_chart_template not copying `contra` (the row lands on the class side, refused by the CHECK, or plain).
  it('a contra template row (asset, contra, credit) is admitted and applies as a contra account', async () => {
    const e = await entityOfType(f, O, 'trust');
    const r = runAs(f.db, null, `BEGIN; INSERT INTO public.chart_template (key) VALUES ('qa_contra_ok');
      INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, contra) VALUES ('qa_contra_ok', '1000-001', 'Accumulated depreciation', '1000', 'asset', 'credit', true);
      SELECT app.apply_chart_template('${e}', 'qa_contra_ok');
      COMMIT;`);
    expect(r.ok, r.err).toBe(true);
    expect(must(`SELECT class, normal_side, contra::text FROM public.ledger_account WHERE entity_id = '${e}' AND number = '1000-001'`, f.db).rows).toEqual([['asset', 'credit', 'true']]);
  });
});

describe('S8: contra is NOT NULL on both tables', () => {
  // Mutant: a nullable contra. With contra NULL the CASE falls to credit, so an asset on credit passes R2 and the CHECK; NOT NULL is what refuses it.
  it('as the superuser, an asset under Assets with side credit and contra NULL is refused 23502; nothing is stored', async () => {
    const w = await world();
    const r = insSuper(f.db, w.e, { number: '1000-001', parent: w.assets.id, cls: 'asset', side: 'credit', contra: null });
    expect(r.ok, r.out).toBe(false);
    expect(r.sqlstate, r.err).toBe('23502');
    expect(must(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}' AND number = '1000-001'`, f.db).rows[0]![0]).toBe('0');
  });
  it('the same row into chart_template_account is refused 23502', () => {
    const r = runAs(f.db, null, `BEGIN; INSERT INTO public.chart_template (key) VALUES ('qa_contra_null');
      INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, contra) VALUES ('qa_contra_null', '1000-001', 'Null', '1000', 'asset', 'credit', NULL);
      ROLLBACK;`);
    expect(r.ok, r.out).toBe(false);
    expect(r.sqlstate, r.err).toBe('23502');
  });
});
