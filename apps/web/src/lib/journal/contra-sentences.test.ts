// POLY-215d, ruling §5 and §7 A7: the line and opening sentences as a pure-function table. Texts are DESIGN design-system-spec.md § Contra accounts,
// "The texts, to pin in tests" @ f314c57e, with the ruling's characters (’ U+2019, – U+2013, · U+00B7). The functions take the stored side and the flag
// as one required last argument (ruling Addendum 1 point 3, SentenceAccount = { normalSide, contra }): effectSentence(cls, side, name, cents, acct),
// openingSentence/openingTail(cls, name, shown, acct). Red until that argument exists and normalSide(cls) and OPENING_SIDES are gone.
import { describe, expect, it } from 'vitest';
import * as model from './model';
import { effectSentence, normalTail, openingSentence, openingTail, splitAmount } from './model';

type Cls = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
type Side = 'debit' | 'credit';
const CLASS_SIDE: Record<Cls, Side> = { asset: 'debit', liability: 'credit', equity: 'credit', income: 'credit', expense: 'debit' };
const flip = (s: Side): Side => (s === 'debit' ? 'credit' : 'debit');
const contra = (cls: Cls) => ({ contra: true, normalSide: flip(CLASS_SIDE[cls]) });
const NAME: Record<Cls, string> = {
  asset: 'Accumulated depreciation – Sailboat', liability: 'Discount on notes payable', equity: 'Owner draws', income: 'Sales returns and allowances', expense: 'Insurance reimbursements',
};
const OFFSETS: Record<Cls, string> = { asset: 'Assets', liability: 'Liabilities', equity: 'Equity', income: 'Income', expense: 'Expenses' };

// The ten contra cells: [class, line side, up|down]. Up on the account's own (flipped) side.
const CONTRA_CELLS: [Cls, Side, 'up' | 'down'][] = [
  ['asset', 'credit', 'up'], ['asset', 'debit', 'down'],
  ['liability', 'debit', 'up'], ['liability', 'credit', 'down'],
  ['equity', 'debit', 'up'], ['equity', 'credit', 'down'],
  ['income', 'debit', 'up'], ['income', 'credit', 'down'],
  ['expense', 'credit', 'up'], ['expense', 'debit', 'down'],
];

describe('the ten contra line sentences (spec table rows 1-10)', () => {
  // Mutants: the plain sentence kept for a contra account; up/down read from the class side; the class name taken from the wrong table.
  it.each(CONTRA_CELLS)('contra %s, a %s line: "<name>, which offsets <Class>, goes %s by <amount>."', (cls, side, dir) => {
    expect(effectSentence(cls, side, NAME[cls], 50000n, contra(cls))).toBe(`${NAME[cls]}, which offsets ${OFFSETS[cls]}, goes ${dir} by $500.00.`);
  });
  // A7: a class that is not asset, stored side credit. A side derived from the class (debit) would read "goes down".
  it('a contra expense (stored side credit), a credit line, goes up: the side is the stored one', () => {
    expect(effectSentence('expense', 'credit', 'Purchase discounts', 8000n, { contra: true, normalSide: 'credit' })).toBe('Purchase discounts, which offsets Expenses, goes up by $80.00.');
  });
  it('the drawn examples in full, lead included', () => {
    expect(`Normal balance Cr${normalTail(effectSentence('asset', 'credit', 'Accumulated depreciation – Sailboat', 50000n, contra('asset')))}`)
      .toBe('Normal balance Cr · Accumulated depreciation – Sailboat, which offsets Assets, goes up by $500.00.');
    expect(`Normal balance Dr${normalTail(effectSentence('equity', 'debit', 'Owner draws', 200000n, contra('equity')))}`)
      .toBe('Normal balance Dr · Owner draws, which offsets Equity, goes up by $2,000.00.');
    expect(`Normal balance Dr${normalTail(effectSentence('income', 'debit', 'Sales returns and allowances', 8000n, contra('income')))}`)
      .toBe('Normal balance Dr · Sales returns and allowances, which offsets Income, goes up by $80.00.');
  });
});

describe('the ten plain line sentences are unchanged (contra: false, the stored side)', () => {
  const PLAIN: [Cls, Side, string][] = [
    ['asset', 'debit', 'What you own in Boat goes up by $12.34.'], ['asset', 'credit', 'What you own in Boat goes down by $12.34.'],
    ['liability', 'debit', 'What you owe on Boat goes down by $12.34.'], ['liability', 'credit', 'What you owe on Boat goes up by $12.34.'],
    ['equity', 'debit', 'Boat, part of the owners’ stake, goes down by $12.34.'], ['equity', 'credit', 'Boat, part of the owners’ stake, goes up by $12.34.'],
    ['income', 'debit', 'Income in Boat goes down by $12.34.'], ['income', 'credit', 'Income in Boat goes up by $12.34.'],
    ['expense', 'debit', 'Spending in Boat goes up by $12.34.'], ['expense', 'credit', 'Spending in Boat goes down by $12.34.'],
  ];
  // Mutant: every sentence routed through the contra form, or the plain form keyed on the stored side.
  it.each(PLAIN)('plain %s, a %s line', (cls, side, text) => {
    expect(effectSentence(cls, side, 'Boat', 1234n, { contra: false, normalSide: CLASS_SIDE[cls] })).toBe(text);
  });
});

describe('the two contra opening lines (spec table rows 11-12)', () => {
  // Mutants: the plain "What you own in … starts at" kept; the lead shown with an empty amount.
  it('a contra asset: "<name>, which offsets Assets, starts at <amount>."; the amount splits out for bold mono', () => {
    const s = openingSentence('asset', 'Accumulated depreciation – Sailboat', '$6,000.00', { contra: true, normalSide: 'credit' });
    expect(s).toBe('Accumulated depreciation – Sailboat, which offsets Assets, starts at $6,000.00.');
    expect(splitAmount(s)).toEqual(['Accumulated depreciation – Sailboat, which offsets Assets, starts at ', '$6,000.00', '.']);
    expect(`Normal balance Cr${openingTail('asset', 'Accumulated depreciation – Sailboat', '$6,000.00', { contra: true, normalSide: 'credit' })}`)
      .toBe('Normal balance Cr · Accumulated depreciation – Sailboat, which offsets Assets, starts at $6,000.00.');
  });
  it('a contra liability: "<name>, which offsets Liabilities, starts at <amount>."', () => {
    expect(openingSentence('liability', 'Discount on notes payable', '$900.00', { contra: true, normalSide: 'debit' })).toBe('Discount on notes payable, which offsets Liabilities, starts at $900.00.');
  });
  it('the lead stands alone while the amount is empty or invalid', () => {
    expect(openingSentence('asset', 'X', null, { contra: true, normalSide: 'credit' })).toBeNull();
    expect(openingTail('liability', 'X', null, { contra: true, normalSide: 'debit' })).toBe('');
  });
  it('the plain opening lines are unchanged', () => {
    expect(openingSentence('asset', 'Sailboat', '$12,500.00', { contra: false, normalSide: 'debit' })).toBe('What you own in Sailboat starts at $12,500.00.');
    expect(openingSentence('liability', 'Boat loan', '$9,000.00', { contra: false, normalSide: 'credit' })).toBe('What you owe on Boat loan starts at $9,000.00.');
  });
});

describe('ruling §4: the class-derived side is gone', () => {
  // Mutant: normalSide(cls) kept and still read by a caller (a contra account would show its class's side).
  it('model.ts no longer exports normalSide', () => {
    expect('normalSide' in model).toBe(false);
  });
  // Addendum 2 point 9: OPENING_SIDES worked the opening's sides out from the class.
  it('model.ts no longer exports OPENING_SIDES', () => {
    expect('OPENING_SIDES' in model).toBe(false);
  });
});
