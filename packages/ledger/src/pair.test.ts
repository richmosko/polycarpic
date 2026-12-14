// POLY-222 ledger unit: pairBankLines (pure), ruling §3.1 @ c3ba985c with its note @ b026e4b0 (amounts equal at the journal's 4 decimals) and
// Addendum 1 A1.1 (rows sorted by id inside); seceng SC4, SC11. A bijection keyed on custodial account, currency, amount in
// cents and the memo as stored, or null; never "first line that fits". Each case names the mutant it kills.
// Red today: src/pair.ts does not exist, so the file fails to load.
import { describe, expect, it } from 'vitest';
import * as m from './pair.ts';

type Line = { custodialAccountId: string; currency: string; native: string; memo: string | null };
type Row = { id: string; custodialAccountId: string | null; currency: string; amount: string; memo: string };
const load = async (): Promise<(lines: Line[], rows: Row[]) => Map<string, number> | null> => {
  const fn = (m as { pairBankLines?: unknown }).pairBankLines;
  expect(typeof fn, 'pair.ts exports pairBankLines').toBe('function');
  return fn as never;
};

const CHK = '00000000-0000-4000-8000-0000000000c1';
const SAV = '00000000-0000-4000-8000-0000000000c2';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const L = (native: string, memo: string | null, o: Partial<Line> = {}): Line => ({ custodialAccountId: CHK, currency: 'USD', native, memo, ...o });
const R = (n: number, amount: string, memo: string, o: Partial<Row> = {}): Row => ({ id: id(n), custodialAccountId: CHK, currency: 'USD', amount, memo, ...o });
const asObj = (m: Map<string, number> | null) => (m === null ? null : Object.fromEntries([...m.entries()].sort()));

describe('pairBankLines: the bijection (ruling §3.1)', () => {
  it('pairs each row to its line by account, currency, cents and memo  [red if: no pair.ts]', async () => {
    const pair = await load();
    expect(asObj(pair([L('-10.2500', 'Alpha'), L('-20.0000', 'Beta')], [R(2, '-20.0000', 'Beta'), R(1, '-10.2500', 'Alpha')]))).toEqual({ [id(1)]: 0, [id(2)]: 1 });
  });
  it('trap 1: equal amounts, different memos, rows in reverse order: each row gets the line with its memo  [red if: memo dropped from the key]', async () => {
    const pair = await load();
    expect(asObj(pair([L('-25.0000', 'Left Cafe'), L('-25.0000', 'Right Cafe')], [R(1, '-25.0000', 'Right Cafe'), R(2, '-25.0000', 'Left Cafe')]))).toEqual({ [id(1)]: 1, [id(2)]: 0 });
  });
  it('trap 2: one memo differs, nothing else does: null, not a partial or first-fit map  [red if: "first line that fits"]', async () => {
    const pair = await load();
    expect(pair([L('-10.0000', 'Kept'), L('-20.0000', 'Drifted')], [R(1, '-10.0000', 'Kept'), R(2, '-20.0000', 'Not drifted')])).toBeNull();
  });
  it('a different currency on one side is null  [red if: currency dropped from the key]', async () => {
    const pair = await load();
    expect(pair([L('-10.0000', 'A'), L('-20.0000', 'B')], [R(1, '-10.0000', 'A', { currency: 'CAD' }), R(2, '-20.0000', 'B')])).toBeNull();
  });
  it('a different custodial account is null; a row with no custodial account pairs nothing  [red if: account dropped from the key]', async () => {
    const pair = await load();
    expect(pair([L('-10.0000', 'A'), L('-20.0000', 'B')], [R(1, '-10.0000', 'A', { custodialAccountId: SAV }), R(2, '-20.0000', 'B')])).toBeNull();
    expect(pair([L('-10.0000', 'A'), L('-20.0000', 'B')], [R(1, '-10.0000', 'A', { custodialAccountId: null }), R(2, '-20.0000', 'B')])).toBeNull();
  });
  it('the sign is part of the amount: -10 never pairs +10  [red if: absolute amounts compared]', async () => {
    const pair = await load();
    expect(pair([L('-10.0000', 'A'), L('20.0000', 'B')], [R(1, '10.0000', 'A'), R(2, '20.0000', 'B')])).toBeNull();
  });
  it('a NULL line memo pairs with nothing, an empty payee included  [red if: NULL coalesced to ""]', async () => {
    const pair = await load();
    expect(pair([L('-10.0000', null), L('-20.0000', 'B')], [R(1, '-10.0000', ''), R(2, '-20.0000', 'B')])).toBeNull();
  });
  it('the memo is compared as stored: no trim, no case fold  [red if: memo normalised]', async () => {
    const pair = await load();
    expect(pair([L('-10.0000', 'Alpha '), L('-20.0000', 'B')], [R(1, '-10.0000', 'Alpha'), R(2, '-20.0000', 'B')])).toBeNull();
    expect(pair([L('-10.0000', 'alpha'), L('-20.0000', 'B')], [R(1, '-10.0000', 'Alpha'), R(2, '-20.0000', 'B')])).toBeNull();
  });
  it('unequal counts overall are null (three lines, two rows; two lines, three rows)  [red if: a surjection accepted]', async () => {
    const pair = await load();
    expect(pair([L('-1.0000', 'A'), L('-2.0000', 'B'), L('-3.0000', 'C')], [R(1, '-1.0000', 'A'), R(2, '-2.0000', 'B')])).toBeNull();
    expect(pair([L('-1.0000', 'A'), L('-2.0000', 'B')], [R(1, '-1.0000', 'A'), R(2, '-2.0000', 'B'), R(3, '-2.0000', 'B')])).toBeNull();
  });
  it('SC4: equal counts overall, different counts within a key (A,A,B against A,B,B) is null  [red if: counts checked only overall]', async () => {
    const pair = await load();
    expect(pair([L('-1.0000', 'A'), L('-1.0000', 'A'), L('-2.0000', 'B')], [R(1, '-1.0000', 'A'), R(2, '-2.0000', 'B'), R(3, '-2.0000', 'B')])).toBeNull();
  });
  it('within one key, lines in line order go to rows in id order  [red if: the assignment depends on input order]', async () => {
    const pair = await load();
    const lines = [L('-5.0000', 'Same'), L('-9.0000', 'Other'), L('-5.0000', 'Same')];
    expect(asObj(pair(lines, [R(7, '-5.0000', 'Same'), R(9, '-9.0000', 'Other'), R(3, '-5.0000', 'Same')]))).toEqual({ [id(3)]: 0, [id(7)]: 2, [id(9)]: 1 });
    expect(asObj(pair(lines, [R(3, '-5.0000', 'Same'), R(7, '-5.0000', 'Same'), R(9, '-9.0000', 'Other')]))).toEqual({ [id(3)]: 0, [id(7)]: 2, [id(9)]: 1 });
  });
  it('a malformed amount on either side is null  [red if: a parse error read as zero or as a match]', async () => {
    const pair = await load();
    expect(pair([L('-10.0000', 'A'), L('-2.0000', 'B')], [R(1, 'ten', 'A'), R(2, '-2.0000', 'B')])).toBeNull();
    expect(pair([L('abc', 'A'), L('-2.0000', 'B')], [R(1, '-10.0000', 'A'), R(2, '-2.0000', 'B')])).toBeNull();
  });
  it('is pure: the inputs are not changed  [red if: a sort in place]', async () => {
    const pair = await load();
    const lines = [L('-5.0000', 'Same'), L('-5.0000', 'Same')];
    const rows = [R(9, '-5.0000', 'Same'), R(3, '-5.0000', 'Same')];
    const snap = JSON.stringify([lines, rows]);
    pair(lines, rows);
    expect(JSON.stringify([lines, rows])).toBe(snap);
  });
});
