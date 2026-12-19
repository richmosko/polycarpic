// POLY-196 (ruling.md §3, Addendum 1 row_duplicate; seceng SC9): the 16 failure codes, and ImportFailure. The same list is held equal to the database's CHECK in
// tests/db/import-failure.test.ts. Titles end [red if: <wrong build>]. Red today: failure.ts does not exist.
import { describe, expect, it } from 'vitest';
import { IMPORT_FAILURE_CODES, ImportFailure } from './failure.ts';

const RULED_CODES = [
  'parser_unavailable', 'parser_timeout', 'parser_crashed', 'parse_failed', 'input_too_large', 'answer_too_large', 'too_many_rows', 'answer_invalid',
  'row_shape', 'row_field', 'row_range', 'row_account', 'row_duplicate', 'run_timeout', 'internal', 'unrecorded',
] as const;

describe('ImportFailureCode', () => {
  it('is exactly the ruled 16 [red if: a code is added, dropped or renamed without the migration and the card copy]', () => {
    expect([...IMPORT_FAILURE_CODES].sort()).toEqual([...RULED_CODES].sort());
  });
});

describe('ImportFailure', () => {
  it('is an Error carrying its code and its row count [red if: the count is lost on the way to recordFailedBatch]', () => {
    const e = new ImportFailure('row_field', 3);
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(ImportFailure);
    expect([e.code, e.rows]).toEqual(['row_field', 3]);
    expect(new ImportFailure('parser_timeout', null).rows).toBeNull();
  });
  it('its message is a fixed string per code, whatever else it carries (SC9) [red if: a parser or JSON.parse message is passed through]', () => {
    const a = new ImportFailure('row_account', 1, { index: 0, field: 'payee' });
    const b = new ImportFailure('row_account', 7, { index: 5, field: 'memo' });
    expect(a.message).toBe(b.message);
    expect(a.message).toContain('row_account');
    expect(a.message).not.toMatch(/payee|memo/);
  });
});
