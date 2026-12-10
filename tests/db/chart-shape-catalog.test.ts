// POLY-65f S7 (moved here by the M3 mutation check): the shape trigger function is SECURITY INVOKER. Read on a catalog-only clone with no ledger fixture:
// a definer shape function also breaks every insert, which would hide this pin behind chart-shape's fixture setup.
// Mutant: ALTER FUNCTION app.ledger_account_shape() SECURITY DEFINER (a definer trigger silently skips the poly_app branch).
import { describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/pg';

describe('S7: the shape trigger function', () => {
  it('is SECURITY INVOKER, and the pin finds the trigger (a passing twin)', () => {
    const db = cloneMigrated();
    const r = must(`SELECT p.prosecdef FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgrelid = 'public.ledger_account'::regclass AND t.tgname = 'ledger_account_30_shape'`, db).rows;
    expect(r).toEqual([['f']]);
  });
});
