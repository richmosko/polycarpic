// POLY-300: the one reader of a journal amount (numeric(20,4) as text) into signed ten-thousandths. Exact, and strict: a text that is not
// such a decimal is never read as zero and never cut short. Titles end [red if: <wrong build>].
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { units, unitsOrNull } from './units.ts';

const GOOD: [string, bigint][] = [
  ['0', 0n], ['0.0000', 0n], ['-0.0000', 0n], ['1', 10000n], ['-1', -10000n], ['50.00', 500000n], ['-50.0000', -500000n],
  ['0.0001', 1n], ['-0.0001', -1n], ['12.5', 125000n], ['12.34', 123400n], ['12.345', 123450n], ['0010.10', 101000n],
  ['9999999999999999.9999', 99999999999999999999n], ['-9999999999999999.9999', -99999999999999999999n],
];
const BAD = ['', ' ', '-', '.', '1.', '.5', '1.23456', '12345678901234567', '1e3', '1,000.00', '+1', '--1', ' 1', '1 ', '1.2.3', 'NaN', 'Infinity', '0x10', '१', '1\n', '\n1', '1\n2'];

describe('units: a journal amount as signed ten-thousandths', () => {
  it('reads every decimal the journal can hold, exactly  [red if: a float on the path, or the sign lost on a value below one]', () => {
    for (const [text, want] of GOOD) {
      expect(units(text), text).toBe(want);
      expect(unitsOrNull(text), text).toBe(want);
    }
  });
  it('throws on a text that is not such a decimal, naming nothing of it  [red if: an empty text read as zero, or a fifth decimal cut off]', () => {
    for (const text of BAD) {
      expect(() => units(text), JSON.stringify(text)).toThrow('not a journal amount');
      expect(unitsOrNull(text), JSON.stringify(text)).toBeNull();
    }
    expect(() => units(undefined as never)).toThrow('not a journal amount');
    expect(() => units(5 as never), 'a number').toThrow('not a journal amount'); // a number would read as the text "5"
    expect(unitsOrNull(null as never)).toBeNull();
  });
  it('the message does not carry the text  [red if: an amount reaches a log through the error]', () => {
    try { units('12.34567'); expect.unreachable(); } catch (e) { expect((e as Error).message).toBe('not a journal amount'); }
  });
  it('the four files that read a stored amount for a correction, an ungroup, a combine or a pairing use this module and pad nothing by hand  [red if: a second reader comes back in one of them]', () => {
    // Left alone on purpose (POLY-300): custodial.ts, dashboard.ts and gl-reads.ts add up sums, which may be longer than one posting's
    // sixteen digits; index.ts reads a request's amount under its own rules.
    const dir = new URL('.', import.meta.url);
    for (const f of ['import-correct.ts', 'import-combine.ts', 'import-ungroup.ts', 'pair.ts']) {
      const text = readFileSync(new URL(f, dir), 'utf8');
      expect(text, f).toContain("from './units.ts'");
      expect(text, `${f}: a reader written by hand`).not.toMatch(/padEnd\(|BigInt\(|Number\(|parseFloat|parseInt/);
      // Only the pairing may take null for a bad text; a sum that reads one as zero would balance on a fault.
      if (f !== 'pair.ts') expect(text, `${f} stops on a bad text`).not.toContain('unitsOrNull');
    }
  });
});
