// POLY-191f: the G3 pass line. Text: DESIGN § Reviewing and posting imported drafts, the check table (as of ef000adf).
import { describe, expect, it } from 'vitest';
import { CHECK_TEXT, PASS_TEXT } from './checks';

const line = (n: number) => PASS_TEXT.G3({ entityName: 'Family Trust', rows: Array.from({ length: n }, () => ({ postedDate: '2026-09-12', amount: '-1.00' })) } as never);

describe('G3 pass line', () => {
  it('names the date for one, "both" for two and "all N" from three  [red if: two reads "all 2", or three reads "both"]', () => {
    expect([line(1), line(2), line(3), line(12)]).toEqual([
      'Dated Sep 12, the bank date',
      'Dated Sep 12, the bank date of both transactions',
      'Dated Sep 12, the bank date of all 3 transactions',
      'Dated Sep 12, the bank date of all 12 transactions',
    ]);
  });
});

// DESIGN § Categories and tax treatments (f6461b64): the G2 category wording and the G5 card text.
describe('G2 no_account and G5 card_account_missing detail', () => {
  const one = { entityName: 'Family Trust', rows: [{ amount: '-12.00' }], lines: [{ amount: '12.00' }] } as never;
  const many = { entityName: 'Family Trust', rows: [{ amount: '-24.10' }], lines: [{ amount: '10.00' }, { amount: '14.10' }] } as never;
  const gate = (lines: number[]) => ({ gate: 'G2', pass: false, code: 'no_account', lines }) as never;
  // Mutants: "account" kept; "this" for a split; the direction words back; the plural forms off.
  it('reads "category", with this/its and the plural forms  [red if: any form drifts from the spec]', () => {
    expect(CHECK_TEXT.no_account(gate([2]), one)).toBe('Line 2 needs a category. Choose what this $12.00 was for.');
    expect(CHECK_TEXT.no_account(gate([3]), many)).toBe('Line 3 needs a category. Choose what its $14.10 was for.');
    expect(CHECK_TEXT.no_account(gate([3, 4]), many)).toBe('Lines 3 and 4 need a category. Choose what each was for.');
    expect(CHECK_TEXT.no_account(gate([2, 3, 5]), many)).toBe('Lines 2, 3 and 5 need a category. Choose what each was for.');
  });
  it('the card text ends at "add the account." and does not offer a draft  [red if: the draft clause returns]', () => {
    expect(CHECK_TEXT.card_account_missing({} as never, { entityName: 'Family Trust', bankAccountName: 'Visa — Bank Y', rows: [], lines: [] } as never)).toBe(
      'Visa — Bank Y has no liability account in Family Trust’s books, so nothing from this card can be posted. Its transactions wait here and nothing is lost. Whoever runs this Polycarpic server can add the account.',
    );
  });
});
