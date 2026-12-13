// POLY-191f: row security on draft_line is G6 (seceng build review F2; RR5 as amended by addendum 12). The same mapping on a real database
// error and through the route's answer is tests/db/posting-tables-db.test.ts.
import { describe, expect, it } from 'vitest';
import { refusalOf } from './refusals.ts';

const rls = (table: string) => Object.assign(new Error(`new row violates row-level security policy for table "${table}"`), { code: '42501' });

describe('a row-security refusal on a draft line', () => {
  it('is gate_failed G6 not_manager, as for the draft [red if: the line table has no row]', () => {
    for (const table of ['draft_line', 'draft']) {
      expect(refusalOf(rls(table)), table).toMatchObject({ code: 'gate_failed', gate: 'G6', check: 'not_manager' });
    }
  });
  it('another table, or a longer name, maps to nothing [red if: the match is a prefix or takes any table]', () => {
    for (const table of ['rule', 'draft_line_x']) expect(refusalOf(rls(table)), table).toBeNull();
  });
});

// POLY-216 R10 (A2, architect-points §8): an import dated on or before the opening is the dates gate with its own code, never a 500.
const A2 = (id: string, text = "is dated on or before its account's opening balance") => Object.assign(new Error(`raw transaction ${id} ${text}`), { code: '23514' });
describe('an import dated on or before an opening balance', () => {
  const id = '0d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
  it('is before_opening at G3, also through a wrapped cause [red if: no map row]', () => {
    expect(refusalOf(A2(id))).toMatchObject({ code: 'before_opening', gate: 'G3', check: 'before_opening' });
    expect(refusalOf(Object.assign(new Error('wrapped'), { cause: A2(id) }))).toMatchObject({ code: 'before_opening', gate: 'G3' });
  });
  it("its check text is the design's banner line, word for word (design-system-spec Post selected) [red if: reworded]", async () => {
    const { CHECK_TEXT, BEFORE_OPENING_TEXT } = await import('./checks.ts');
    const line = 'dated on or before the account’s opening balance, so it can’t post. Its line in the list says how to fix it.';
    expect(BEFORE_OPENING_TEXT).toBe(line);
    expect(CHECK_TEXT.before_opening({ gate: 'G3', code: 'before_opening' } as never, {} as never)).toBe(line);
  });
  it('another 23514 text, another SQLSTATE, or a non-uuid id maps to nothing [red if: the match is loose]', () => {
    expect(refusalOf(A2(id, 'is dated oddly'))).toBeNull();
    expect(refusalOf(Object.assign(A2(id), { code: '23505' }))).toBeNull();
    expect(refusalOf(A2('not-a-uuid'))).toBeNull();
    expect(refusalOf(Object.assign(new Error(`raw transaction ${id} is dated on or before its account's opening balance and more`), { code: '23514' }))).toBeNull();
    expect(refusalOf(A2(id, "is dated after its account's opening balance"))).toBeNull();
  });
});
