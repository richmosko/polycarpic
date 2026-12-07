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
