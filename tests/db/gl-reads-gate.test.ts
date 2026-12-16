// POLY-206 (POLY-206d): seceng-206-read.md G1 (role gate first), G3 (entity filter besides RLS, with a member of both entities) and G9 (query
// cost) on the four @poly/ledger reads, called as the product calls them (withSession as poly_app). Route-level conditions are in gl-routes.test.ts.
// Titles end [red if: …], the condition's planted fault.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedWorld } from './helpers/feeds';
import { line, posted } from './helpers/manual';
import { asUser, one, rowsOf, type User, type World } from './helpers/posting';
import { lockOnly } from './helpers/locked';
import { must } from './helpers/sql';
import { connect, disconnect, signedIn } from './helpers/web-api';
import { gl, type Ledger } from './helpers/gl';

let db: string;
let L: Ledger;
let A: World; // the entity in the path
let B: World; // another entity whose manager and viewer are A's too
let aEntry: string; let bEntry: string; let bAccount: string; let aAccount: string;
let locked: User;
const UNKNOWN = '00000000-0000-4000-8000-00000000dead';
const RANGE = { from: '2026-01-01', to: '2026-12-31' };

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  L = await gl();
  A = await fedWorld(db);
  B = await fedWorld(db);
  aAccount = A.expenses;
  bAccount = B.expenses;
  aEntry = (await posted(A, [line(A.expenses, 'debit', '12.00'), line(A.income, 'credit', '12.00')], { date: '2026-02-02', description: 'A entry' })).entryId;
  bEntry = (await posted(B, [line(B.expenses, 'debit', '34.00'), line(B.income, 'credit', '34.00')], { date: '2026-02-02', description: 'B entry' })).entryId;
  // G3: A's manager and viewer hold B too, so row-level security admits B's rows and only the reads' own entity filter keeps them out.
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${B.e}', '${A.manager.id}', 'manager'), ('${B.e}', '${A.viewer.id}', 'viewer')`, db);
  // G1: a locked seat on A (A is shared: owner, manager, viewer), as locked-routes.test.ts makes one.
  locked = signedIn(db);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${A.e}', '${locked.id}', 'viewer')`, db);
  lockOnly(db, locked.id);
});
afterAll(() => disconnect());

type Read = 'chartTree' | 'accountRegister' | 'journalEntries' | 'ledgerEntry';
const call = (u: User, read: Read, e: string, o: { account?: string; entry?: string; focus?: string } = {}) =>
  asUser(u, (_q, tx) => {
    switch (read) {
      case 'chartTree': return L.chartTree(tx, e, '2026-12-31');
      case 'accountRegister': return L.accountRegister(tx, e, o.account ?? aAccount, {}, '2026-12-31');
      case 'journalEntries': return L.journalEntries(tx, e, { ...RANGE, ...(o.focus ? { focus: o.focus } : {}) });
      case 'ledgerEntry': return L.ledgerEntry(tx, e, o.entry ?? aEntry);
    }
  });
const outcome = (p: Promise<unknown>) => p.then((v) => ({ threw: null as string | null, v }), (e: unknown) => ({ threw: (e as Error)?.constructor?.name ?? String(e), v: null }));
const READS: Read[] = ['chartTree', 'accountRegister', 'journalEntries', 'ledgerEntry'];

describe('G1: each read checks has_role(entity, viewer) first and throws LedgerRefused', () => {
  it.each(READS)('%s: a locked seat, a non-member and an unknown entity each throw LedgerRefused, never an empty answer [red if: the gate is removed from the read (the journal list then answers an empty page)]', async (read) => {
    for (const [label, u, e] of [['locked seat', locked, A.e], ['non-member', A.outsider, A.e], ['unknown entity', A.manager, UNKNOWN]] as const) {
      const got = await outcome(call(u, read, e));
      expect(got.threw, `${read}, ${label}: answered ${JSON.stringify(got.v)?.slice(0, 120)}`).toBe('LedgerRefused');
    }
  });
  it.each(READS)('%s: the control, a viewer of A reads it [red if: the gate refuses a viewer]', async (read) => {
    expect((await outcome(call(A.viewer, read, A.e))).threw).toBeNull();
  });
});

describe('G3: every read filters on the path entity itself; ids of another entity the caller CAN read are not found', () => {
  it('under A, B\'s account on the register throws LedgerRefused [red if: the account lookup drops its entity_id predicate]', async () => {
    expect((await outcome(call(A.manager, 'accountRegister', A.e, { account: bAccount }))).threw).toBe('LedgerRefused');
  });
  it('under A, B\'s entry on the entry read throws LedgerRefused [red if: the entry lookup drops its entity_id predicate]', async () => {
    expect((await outcome(call(A.manager, 'ledgerEntry', A.e, { entry: bEntry }))).threw).toBe('LedgerRefused');
  });
  it('under A, B\'s entry as `focus` gives the very answer of no focus [red if: focus is looked up outside the entity]', async () => {
    expect(await call(A.manager, 'journalEntries', A.e, { focus: bEntry })).toEqual(await call(A.manager, 'journalEntries', A.e));
  });
  it('A\'s journal list over a range holding B\'s entry lists none of B\'s entries; A\'s chart and register name none of B\'s accounts [red if: a query relies on RLS alone]', async () => {
    const bIds = new Set(rowsOf(db, `SELECT id FROM public.journal_entry WHERE entity_id = '${B.e}' UNION ALL SELECT id FROM public.ledger_account WHERE entity_id = '${B.e}'`).map((r) => r[0]!));
    for (const read of READS) {
      const wire = JSON.stringify(await call(A.manager, read, A.e));
      for (const id of bIds) expect(wire.includes(id), `${read} names B's ${id}`).toBe(false);
    }
  });
  it('allTotal counts A\'s entries only, though the caller reads B too (SQL count of A\'s entries) [red if: allTotal is counted under RLS alone]', async () => {
    const r: any = await call(A.manager, 'journalEntries', A.e);
    expect(r.allTotal).toBe(Number(one(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${A.e}'`)));
    expect(Number(one(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${B.e}'`)), 'the fixture: B has entries').toBeGreaterThan(0);
  });
  it('the control: the same member reads B\'s entry and account under B (the seat is live, so the cases above can fail) [red if: the fixture seat is missing]', async () => {
    expect((await outcome(call(A.manager, 'ledgerEntry', B.e, { entry: bEntry }))).threw).toBeNull();
    expect((await outcome(call(A.manager, 'accountRegister', B.e, { account: bAccount }))).threw).toBeNull();
    expect(JSON.stringify(await call(A.manager, 'journalEntries', B.e))).toContain(bEntry);
  });
});

describe('G9: query cost', () => {
  /** Count the statements a read sends through the transaction (drizzle's execute), as adjustment-routes.test.ts wraps tx. */
  const counted = async (u: User, e: string): Promise<number> => {
    let n = 0;
    await asUser(u, async (_q, tx) => {
      const wrap = new Proxy(tx, {
        get(t, k) {
          if (k === 'execute') return (...a: unknown[]) => { n++; return t.execute(...(a as [never])); };
          const v = t[k];
          return typeof v === 'function' ? v.bind(t) : v;
        },
      });
      return L.chartTree(wrap, e, '2026-12-31');
    });
    return n;
  };
  it('the chart sends the same number of statements with 20 more accounts holding lines: balances are one aggregate, not one query per account [red if: a balance query per account]', async () => {
    const w = await fedWorld(db);
    const before = await counted(w.manager, w.e);
    for (let i = 0; i < 20; i++) {
      const id = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
        SELECT '${w.e}', '${1500 + i + 1}', 'Box ${String.fromCharCode(65 + i)}', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`);
      await posted(w, [line(id, 'debit', '1.00'), line(w.income, 'credit', '1.00')], { date: '2026-02-02' });
    }
    expect(await counted(w.manager, w.e)).toBe(before);
  });
  it('the journal list carries no legs: no row holds `lines`, `legs` or `trail` (the entry read loads them on demand) [red if: the list loads each entry\'s lines]', async () => {
    const r: any = await call(A.manager, 'journalEntries', A.e);
    expect(r.rows.length).toBeGreaterThan(0);
    for (const row of r.rows) for (const k of ['lines', 'legs', 'trail']) expect(row, k).not.toHaveProperty(k);
  });
});
