// POLY-210g §10.1 / K1.2-K1.3: the integrity rules of ledger_account_30_shape that hold for EVERY inserter (ruling §2 R1-R4):
// a seed or migration (the superuser here) and a signed-in manager (poly_app) are refused alike, each 23514 with the ruled message.
// Each case builds a row that breaks exactly one rule, so the refusal is that rule's. Every refusal has a passing twin.
// Red today: the guard checks class, side and the tag requirement for poly_app only (and answers 42501); the superuser is admitted.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ID, expectRefused, fail, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { insApp, insSuper, plant, type Ins } from './helpers/account';

let f: LedgerFx;
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

const world = async () => {
  const e = await entityOfType(f, ID.owner, 'trust');
  return { e, assets: acct(f.db, e, 'assets'), liab: acct(f.db, e, 'liabilities'), eq: acct(f.db, e, 'equity'), ded: acct(f.db, e, 'deductible_expense'), inc: acct(f.db, e, 'income') };
};
type W = Awaited<ReturnType<typeof world>>;
/** [name, row that breaks one rule, SQLSTATE 23514 message, a row that is the same shape and passes]. */
const rules: [string, (w: W) => Ins, RegExp, (w: W) => Ins][] = [
  // Mutant: the class check applies to poly_app only, or compares against the wrong ancestor. R1.
  ['R1 an asset under liabilities', (w) => ({ number: '2000-001', parent: w.liab.id, cls: 'asset' }), /^ledger account .+ class asset differs from its parent's class liability$/,
    (w) => ({ number: '2000-001', parent: w.liab.id, cls: 'liability' })],
  ['R1 an expense under income', (w) => ({ number: '4050', parent: w.inc.id, cls: 'expense', tag: 'ordinary_income' }), /^ledger account .+ class expense differs from its parent's class income$/,
    (w) => ({ number: '4050', parent: w.inc.id, cls: 'income', tag: 'ordinary_income' })],
  // Mutant: the side follows the parent rather than the class, or is unchecked. R2.
  ['R2 a liability that debits', (w) => ({ number: '2000-001', parent: w.liab.id, cls: 'liability', side: 'debit' }), /^ledger account .+ normal side does not follow its class$/,
    (w) => ({ number: '2000-001', parent: w.liab.id, cls: 'liability', side: 'credit' })],
  ['R2 an asset that credits', (w) => ({ number: '1000-001', parent: w.assets.id, cls: 'asset', side: 'credit' }), /^ledger account .+ normal side does not follow its class$/,
    (w) => ({ number: '1000-001', parent: w.assets.id, cls: 'asset', side: 'debit' })],
  ['R2 equity that debits', (w) => ({ number: '3000-001', parent: w.eq.id, cls: 'equity', side: 'debit' }), /^ledger account .+ normal side does not follow its class$/,
    (w) => ({ number: '3000-001', parent: w.eq.id, cls: 'equity', side: 'credit' })],
  // Mutant: R3 enforced in the app only (POLY-65's open condition: an untagged account under a group is invisible to tax).
  ['R3 an untagged expense under a category group', (w) => ({ number: '6050', parent: w.ded.id, cls: 'expense', tag: null }), /^ledger account .+ under a category group needs a tax tag$/,
    (w) => ({ number: '6050', parent: w.ded.id, cls: 'expense', tag: 'charitable' })],
  ['R3 an untagged income under the income group', (w) => ({ number: '4050', parent: w.inc.id, cls: 'income', tag: null }), /^ledger account .+ under a category group needs a tax tag$/,
    (w) => ({ number: '4050', parent: w.inc.id, cls: 'income', tag: 'ordinary_income' })],
  // Mutant: a tag admitted outside the four groups (Principal Q4: no tax tags outside income and expense). R4.
  ['R4 a tag on an asset', (w) => ({ number: '1000-001', parent: w.assets.id, cls: 'asset', tag: 'charitable' }), /^ledger account .+ tax tag charitable does not belong to its group$/,
    (w) => ({ number: '1000-001', parent: w.assets.id, cls: 'asset' })],
  ['R4 a tag of another group', (w) => ({ number: '6050', parent: w.ded.id, cls: 'expense', tag: 'ordinary_income' }), /^ledger account .+ tax tag ordinary_income does not belong to its group$/,
    (w) => ({ number: '6050', parent: w.ded.id, cls: 'expense', tag: 'charitable' })],
];

describe.each(rules)('%s', (_label, bad, msg, good) => {
  it('is refused 23514 for the superuser, and the compliant twin passes', async () => {
    const w = await world();
    expectRefused(insSuper(f.db, w.e, bad(w)), '23514', msg);
    const ok = insSuper(f.db, w.e, good(w));
    expect(ok.ok, ok.err).toBe(true);
  });
  it('is refused 23514 for a signed-in manager (poly_app), and the compliant twin passes', async () => {
    const w = await world();
    const x = await fail(insApp(f, ID.owner, w.e, bad(w)));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(msg);
    await insApp(f, ID.owner, w.e, good(w));
  });
});

describe('R3 reaches rows no app path makes: the plant helper agrees with the guard', () => {
  // Mutant: R3 keyed on the parent rather than the root: an untagged row under a tagged category.
  it('an untagged child under a tagged category is refused 23514 as well', async () => {
    const w = await world();
    const cat = plant(f.db, w.e, { number: '6050', parent: w.ded.id, tag: 'charitable' });
    expectRefused(insSuper(f.db, w.e, { number: '6050-001', parent: cat, tag: null }), '23514', /^ledger account .+ under a category group needs a tax tag$/);
  });
});
