// POLY-191f: the G3 pass line. Text: DESIGN § Reviewing and posting imported drafts, the check table (as of ef000adf).
import { describe, expect, it } from 'vitest';
import { PASS_TEXT } from './checks';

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
