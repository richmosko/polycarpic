// POLY-212 after the merge with POLY-206: a move and the General Ledger's figures. Sailboat (own 45000.00, its contra Accumulated depreciation
// 6000.00 under it, total 39000.00) moves with its contra under Petty cash (own 1758.51). Expected figures are helpers/gl.ts's worked ones, at
// 2026-03-31; nothing is read from the build. After the move: each own balance is unchanged; Petty cash's total takes Sailboat's (1758.51 + 39000.00
// = 40758.51); Sailboat keeps 39000.00 with its contra still under it; Assets stay 43908.51 and A = L + E + RE + NI; both registers read as before.
// Plant: the writer gives the descendants the target as their parent (the subtree flattened), and the move refuses or a total is wrong.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { asUser, type User } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';
import { c, cents, gl, glBooks, rootOf, rowOf, type Books, type Ledger } from './helpers/gl';

let db: string;
let b: Books;
let L: Ledger & Record<string, any>;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  L = (await gl()) as any;
  b = await glBooks(db);
});
afterAll(() => disconnect());

const AS_OF = '2026-03-31';
const chart = (u: User = b.w.manager) => asUser(u, (_q, tx) => L.chartTree(tx, b.w.e, AS_OF));
const register = (accountId: string) => asUser(b.w.manager, (_q, tx) => L.accountRegister(tx, b.w.e, accountId, {}, AS_OF));
const regRows = (r: any) => r.rows.map((x: any) => [x.entryId, x.postingDate, cents(x.debit), cents(x.credit), cents(x.balance), x.status]);
const root = (t: any, key: string) => rowOf(t, rootOf(db, b.w.e, key));

describe('a move and the General Ledger figures', () => {
  // Mutants: the subtree flattened under the target (the contra leaves Sailboat); a total read from the old parent; a register read by number.
  it('Sailboat and its contra under Petty cash: own balances unchanged, Petty cash\'s total takes Sailboat\'s, Assets unchanged, A = L + E + RE + NI, registers unchanged [red if: a total or a register follows the old place]', async () => {
    const before = await chart();
    const regSail = regRows(await register(b.sailboat));
    const regDep = regRows(await register(b.accDep));
    expect([rowOf(before, b.sailboat).total, rowOf(before, b.petty).total].map(cents)).toEqual([c('39000.00'), c('1758.51')]);

    const p = await asUser(b.w.manager, (_q, tx) => L.moveAccountPreview(tx, b.w.e, b.sailboat, b.petty));
    expect(p.rows.map((r: any) => r.id)).toEqual([b.sailboat, b.accDep]);
    await asUser(b.w.manager, (_q, tx) => L.moveAccount(tx, b.w.e, b.sailboat, b.petty, p.expect));

    const t = await chart();
    expect(rowOf(t, b.sailboat).parentId).toBe(b.petty);
    expect(rowOf(t, b.accDep).parentId).toBe(b.sailboat);
    expect([rowOf(t, b.sailboat).balance, rowOf(t, b.sailboat).total, rowOf(t, b.accDep).balance, rowOf(t, b.petty).balance, rowOf(t, b.petty).total].map(cents))
      .toEqual([c('45000.00'), c('39000.00'), c('6000.00'), c('1758.51'), c('40758.51')]);
    const A = root(t, 'assets').total;
    expect(cents(A)).toBe(c('43908.51'));
    expect(cents(A) - cents(root(t, 'liabilities').total) - cents(root(t, 'equity').total) - cents(t.equity.retainedEarnings) - cents(t.equity.netIncome), 'A - L - E - RE - NI').toBe(0n);
    expect(regRows(await register(b.sailboat))).toEqual(regSail);
    expect(regRows(await register(b.accDep))).toEqual(regDep);
    // A viewer reads the same figures.
    const v = await chart(b.w.viewer);
    expect([rowOf(v, b.petty).total, root(v, 'assets').total]).toEqual([rowOf(t, b.petty).total, A]);
  });
});
