// POLY-107c: the package's own checks, with no database (arch-ruling section 2.2 and assertions 14, 15; the brief's "a case at each edge").
// The app-side checks mirror the database for error messages only. A stand-in transaction proves "validation passed": it throws a
// sentinel the moment the package touches it, so an input that is accepted shows the sentinel, one that is refused shows a LedgerInputError.
import { describe, expect, it } from 'vitest';
import { LedgerInputError, formatJournalId, postEntry, postEntries, type EntryInput } from './index.ts';

const REACHED = 'reached the database';
const tx: any = new Proxy({}, { get() { throw new Error(REACHED); }, has() { return true; } });
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b1';
const ENTITY = '00000000-0000-4000-8000-0000000000e1';
const line = (accountId: string, amount: string, over: object = {}) => ({ accountId, currency: 'USD', nativeAmount: amount, baseAmount: amount, ...over });
const entry = (lines: any[], over: Partial<EntryInput> = {}): EntryInput => ({ entityId: ENTITY, postingDate: '2026-01-15', description: 'd', sourceRef: 'import', lines, ...over }) // POLY-216 SC8: the marker is required;
const pair = (x: string, y = `-${x.replace(/^-/, '')}`) => [line(A, x), line(B, y)];

/** The outcome of postEntry on `e`: the LedgerInputError code, 'db' when validation passed, or the unexpected error. */
async function outcome(e: EntryInput): Promise<string> {
  try { await postEntry(tx, e); return 'posted'; } catch (err: any) {
    if (err instanceof LedgerInputError) return err.code;
    return err?.message?.includes(REACHED) || String(err).includes(REACHED) ? 'db' : `unexpected: ${err?.message ?? err}`;
  }
}

describe('amounts: scaled bigint sums, never floats (assertion 15)', () => {
  // Mutant: Number() sums: 0.1 + 0.2 - 0.3 is not 0 in floating point and would be refused.
  it('0.1 + 0.2 - 0.3 balances and passes validation', async () => {
    expect(await outcome(entry([line(A, '0.1000'), line(B, '0.2000'), line(A, '-0.3000')]))).toBe('db');
  });
  it('0.0001 and -0.0001 balance and pass', async () => { expect(await outcome(entry(pair('0.0001')))).toBe('db'); });
  it('16 integer digits pass, 17 are refused as bad_amount (the numeric(20,4) edge)', async () => {
    const ok = '1234567890123456.0000';
    expect(await outcome(entry(pair(ok)))).toBe('db');
    expect(await outcome(entry(pair('12345678901234567.0000')))).toBe('bad_amount');
  });
  // Mutant: the pattern allows five decimals, and numeric(20,4) would round them silently.
  it('five decimal places are refused before the database sees them', async () => { expect(await outcome(entry(pair('0.00001')))).toBe('bad_amount'); });
  it('amounts that are not plain decimals are bad_amount: exponent, NaN, Infinity, empty, a leading plus, spaces, a JS number', async () => {
    for (const bad of ['1e3', 'NaN', 'Infinity', '-Infinity', '', '+1.0', ' 1.0', '1.0 ', '1,5', '.5', '5.'])
      expect(await outcome(entry([line(A, bad), line(B, '-1.0000')])), JSON.stringify(bad)).toBe('bad_amount');
    expect(await outcome(entry([line(A, 1.5 as any), line(B, '-1.5000')]))).toBe('bad_amount');
  });
  it('a plain integer and a one-to-four place decimal are accepted; negative and fractional forms balance', async () => {
    for (const x of ['5', '5.1', '5.12', '5.123', '5.1234']) expect(await outcome(entry(pair(x))), x).toBe('db');
  });
  it('the native amount follows the same pattern as the base amount', async () => {
    expect(await outcome(entry([line(A, '1.0000', { nativeAmount: '1.00001' }), line(B, '-1.0000')]))).toBe('bad_amount');
  });
  it('fxRate: ten places pass, eleven are bad_amount', async () => {
    expect(await outcome(entry([line(A, '1.0000', { fxRate: '1.0123456789' }), line(B, '-1.0000')]))).toBe('db');
    expect(await outcome(entry([line(A, '1.0000', { fxRate: '1.01234567891' }), line(B, '-1.0000')]))).toBe('bad_amount');
  });
});

describe('balance and line count', () => {
  it('an unbalanced entry is refused: unbalanced; a single-cent difference is enough', async () => {
    expect(await outcome(entry([line(A, '10.0000'), line(B, '-9.9999')]))).toBe('unbalanced');
  });
  it('no line and one line are too_few_lines, even a zero-base line', async () => {
    expect(await outcome(entry([]))).toBe('too_few_lines');
    expect(await outcome(entry([line(A, '0.0000', { nativeAmount: '1.0000' })]))).toBe('too_few_lines');
  });
  // The edge of the bound: line_no 1..500.
  it('500 lines pass validation, 501 are too_many_lines', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => line(i % 2 ? B : A, i % 2 ? '-1.0000' : '1.0000'));
    expect(await outcome(entry(many(500)))).toBe('db');
    expect(await outcome(entry(many(501).slice(0, 501)))).toBe('too_many_lines');
  });
  it('the first refusal wins in a fixed order only for the caller\'s message; every refusal is a LedgerInputError with a code', async () => {
    try { await postEntry(tx, entry([])); expect.unreachable(); } catch (e: any) {
      expect(e).toBeInstanceOf(LedgerInputError);
      expect(e).toBeInstanceOf(Error);
      expect(['too_few_lines', 'unbalanced', 'bad_amount', 'bad_date', 'too_many_lines', 'already_corrected', 'is_reversal']).toContain(e.code);
    }
  });
});

describe('dates', () => {
  it('a real calendar date passes; an impossible or malformed one is bad_date', async () => {
    expect(await outcome(entry(pair('1.0000'), { postingDate: '2024-02-29' }))).toBe('db');
    for (const bad of ['2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', '26-01-01', '2026-1-1', 'infinity', '-infinity', '', '2026-01-15T00:00:00Z'])
      expect(await outcome(entry(pair('1.0000'), { postingDate: bad })), bad).toBe('bad_date');
  });
});

describe('postEntries', () => {
  it('validates every entry before it touches the database: one bad entry refuses the batch with nothing sent', async () => {
    const good = entry(pair('1.0000'));
    const bad = entry([line(A, '1.0000')]);
    for (const order of [[good, bad], [bad, good]]) {
      try { await postEntries(tx, order); expect.unreachable(); } catch (e: any) { expect(e).toBeInstanceOf(LedgerInputError); }
    }
  });
});

describe('formatJournalId', () => {
  it('six digits minimum, more when needed (JE-000214)', () => {
    expect(formatJournalId('214')).toBe('JE-000214');
    expect(formatJournalId('1')).toBe('JE-000001');
    expect(formatJournalId('999999')).toBe('JE-999999');
    expect(formatJournalId('1000000')).toBe('JE-1000000');
    expect(formatJournalId('9007199254740993')).toBe('JE-9007199254740993'); // beyond Number's safe range: the id is text, never a float
  });
});
