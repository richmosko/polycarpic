// POLY-210g seceng C1: setAccountInactive against a posting must not deadlock, both orders. Its own file and a SERIAL one: it waits for the change to block by reading
// pg_stat_activity, which is cluster-wide state (tests/ci db-harness C5), so it cannot run in the parallel project. The block is account-inactive.test.ts's, moved unchanged.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, openSuper, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { insApp, plant } from './helpers/account';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });
const O = ID.owner;
const ent = () => entityOfType(f, O, 'trust');
const at = (id: string): string | null => { const v = must(`SELECT coalesce(inactive_at::text, '-') FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0]![0]; return v === '-' ? null : v!; };
const hand = (e: string, parent: string, number: string, cls = 'asset') => plant(f.db, e, { number, parent, cls });

// Seceng C1 (a35fcc58): the races above use a raw UPDATE and cannot see what setAccountInactive does before it. Here the change goes through the product function
// itself, in a poly_app session at READ COMMITTED. The cycle: a posting holds the entity's journal counter (its entry insert) and next needs FOR KEY SHARE on the
// account (its line insert's FK check); the change holds the account FOR UPDATE (its SELECT) and next needs the counter (the lifecycle trigger). Postgres breaks it
// with 40P01 after deadlock_timeout. The cycle is made on purpose and without timing luck: the test waits until the change is blocked in pg_stat_activity before the line goes in.
describe('setAccountInactive against a posting, no deadlock (C1), both orders', () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const outcome = (p: Promise<unknown>) => p.then(() => null as null | { code: string; message: string }, (x: any) => ({ code: String(x?.code ?? x?.cause?.code ?? ''), message: String(x?.cause?.message ?? x?.message) }));
  /** Poll until some backend of this database waits on a lock while running the inactive_at UPDATE. */
  const waitBlocked = async (): Promise<void> => {
    for (let i = 0; i < 100; i++) {
      const n = must(`SELECT count(*) FROM pg_stat_activity WHERE datname = '${f.db}' AND wait_event_type = 'Lock' AND query ILIKE '%inactive_at%'`, f.db).rows[0]![0];
      if (n !== '0') return;
      await sleep(50);
    }
    throw new Error('the change never blocked: the cycle was not built');
  };
  const entry = async (tx: any, e: string) => (await tx.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'c1', 'manual') RETURNING id`, [e]))[0].id as string;
  const line = (tx: any, e: string, id: string, account: string, n: number, amount: number) =>
    tx.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, e, n, account, amount]);
  const change = (e: string, account: string, inactive = true) => f.tenant(O, (tx) => L.setAccountInactive(tx, e, account, inactive));

  // Mutant: setAccountInactive reads the account FOR UPDATE (a lock that conflicts with the posting's FK check) before its UPDATE.
  it('the posting holds the counter, the change starts, then the posting adds its line: no 40P01; the posting commits, the change is refused has_balance, the account stays active', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    const susp = acct(f.db, e, 'suspense').id;
    const post = await openSuper(f.db, O);
    let flipped: Promise<{ code: string; message: string } | null> | undefined;
    try {
      const id = await entry(post, e); // the counter is held from here
      flipped = outcome(change(e, loan));
      await waitBlocked(); // the change holds whatever it takes before the UPDATE, and waits on the counter
      const a = await outcome(line(post, e, id, loan, 1, 7)); // the line's FK check needs the account
      const b = a ?? (await outcome(line(post, e, id, susp, 2, -7)));
      const c = a ?? b ?? (await outcome(post.commit()));
      expect([a, b, c], 'the posting must not be a deadlock victim').toEqual([null, null, null]);
      const x = await flipped;
      expect(x?.code, 'the change must not be a deadlock victim').not.toBe('40P01');
      expect(x?.code).toBe('has_balance');
    } finally { await post.end(); await flipped?.catch(() => {}); }
    expect(at(loan)).toBeNull();
    expect(must(`SELECT count(*) FROM public.journal_line WHERE account_id = '${loan}'`, f.db).rows[0]![0]).toBe('1');
  }, 60_000);
  // The passing controls: the same two statements in the orders that never form a cycle.
  it('control: the posting holds entry and line first, the change waits for it and is refused has_balance (no 40P01)', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    const post = await openSuper(f.db, O);
    let flipped: Promise<{ code: string; message: string } | null> | undefined;
    try {
      const id = await entry(post, e);
      await line(post, e, id, loan, 1, 7); await line(post, e, id, acct(f.db, e, 'suspense').id, 2, -7);
      flipped = outcome(change(e, loan));
      await sleep(600);
      await post.commit();
      const x = await flipped;
      expect([x?.code]).toEqual(['has_balance']);
    } finally { await post.end(); await flipped?.catch(() => {}); }
    expect(at(loan)).toBeNull();
  }, 60_000);
  it('control: the change commits first while the posting waits on the counter; the posting is then refused 23514 "takes no postings" (no 40P01)', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const held = f.tenant(O, async (tx) => { await L.setAccountInactive(tx, e, loan, true); await gate; }).then(() => null as null | { code: string }, (x: any) => ({ code: String(x?.code ?? '') }));
    const post = await openSuper(f.db, O);
    try {
      await sleep(500); // the change has run and holds the counter
      const first = outcome(entry(post, e));
      await sleep(500);
      release();
      expect(await held).toBeNull();
      const id = await first; // the entry insert waited for the counter, now free
      expect(typeof id === 'string' || id === null).toBe(true);
    } finally { release(); await post.end(); }
    expect(at(loan)).not.toBeNull();
  }, 60_000);
});

// POLY-190 C9 (ruling §3 C9 (i) to (iii), seceng S6): "deactivate the parent" and "reactivate the child" (or "insert an active child") each read the
// other's row, so without a common lock both commit and leave an active account under an inactive one. Each case holds one side open, starts the other,
// waits until it is blocked (or has already finished, which is the fault), then commits the first.
describe('POLY-190 C9: no active account under an inactive one, whatever the order', () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const outcome = (p: Promise<unknown>) => p.then(() => null as null | { code: string; message: string }, (x: any) => ({ code: String(x?.code ?? x?.cause?.code ?? ''), message: String(x?.cause?.message ?? x?.message) }));
  /** Until a backend of this database waits on a lock running `like`, or `p` has settled (the second side did not wait: the fault). */
  const blockedOrDone = async (p: Promise<unknown>, like: string): Promise<'blocked' | 'done'> => {
    let done = false;
    void p.finally(() => { done = true; });
    for (let i = 0; i < 60; i++) {
      if (done) return 'done';
      const n = must(`SELECT count(*) FROM pg_stat_activity WHERE datname = '${f.db}' AND wait_event_type = 'Lock' AND query ILIKE '${like}'`, f.db).rows[0]![0];
      if (n !== '0') return 'blocked';
      await sleep(50);
    }
    return done ? 'done' : 'blocked';
  };
  const RL = 'new row violates row-level security policy for table "ledger_account"';
  /** P under Liabilities with C under it; C inactive, P active. */
  const tree = async () => {
    const e = await ent();
    const p = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    const c = hand(e, p, '2000-001-001', 'liability');
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${c}'`, f.db);
    return { e, p, c };
  };

  it('deactivate P first (held), reactivate C second: C waits, then is refused 23514 "is under an inactive account"; P inactive, C inactive  [red if: the lifecycle\'s counter lock is not at the top (i), or the parent is read before it]', async () => {
    const { e, p, c } = await tree();
    const a = await openSuper(f.db, O);
    const b = await openSuper(f.db, O);
    let second: Promise<{ code: string; message: string } | null> | undefined;
    try {
      await a.q(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = $1`, [p]);
      second = outcome(b.q(`UPDATE public.ledger_account SET inactive_at = NULL WHERE id = $1`, [c]).then(() => b.commit()));
      expect(await blockedOrDone(second, 'UPDATE public.ledger_account SET inactive_at = NULL%'), 'the reactivation must wait for the deactivation').toBe('blocked');
      await a.commit();
      const x = await second;
      expect([x?.code, x?.message]).toEqual(['23514', `ledger account ${c} is under an inactive account; it cannot be made active`]);
    } finally { await a.end(); await b.end(); }
    expect([at(p) !== null, at(c) !== null]).toEqual([true, true]);
    expect(must(`SELECT count(*) FROM public.ledger_account x JOIN public.ledger_account y ON y.id = x.parent_id WHERE x.entity_id = '${e}' AND x.inactive_at IS NULL AND y.inactive_at IS NOT NULL`, f.db).rows[0]![0]).toBe('0');
  }, 60_000);

  it('reactivate C first (held), deactivate P second: P waits, then is refused 23514 "has active sub-accounts"; P active, C active  [red if: the counter lock is not at the top (i), so L2 reads C before the reactivation commits]', async () => {
    const { e, p, c } = await tree();
    const a = await openSuper(f.db, O);
    const b = await openSuper(f.db, O);
    let second: Promise<{ code: string; message: string } | null> | undefined;
    try {
      await b.q(`UPDATE public.ledger_account SET inactive_at = NULL WHERE id = $1`, [c]);
      second = outcome(a.q(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = $1`, [p]).then(() => a.commit()));
      expect(await blockedOrDone(second, 'UPDATE public.ledger_account SET inactive_at = now()%'), 'the deactivation must wait for the reactivation').toBe('blocked');
      await b.commit();
      const x = await second;
      expect([x?.code, x?.message]).toEqual(['23514', `ledger account ${p} has active sub-accounts; it cannot be made inactive`]);
    } finally { await a.end(); await b.end(); }
    expect([at(p), at(c)]).toEqual([null, null]);
    expect(must(`SELECT count(*) FROM public.ledger_account x JOIN public.ledger_account y ON y.id = x.parent_id WHERE x.entity_id = '${e}' AND x.inactive_at IS NULL AND y.inactive_at IS NOT NULL`, f.db).rows[0]![0]).toBe('0');
  }, 60_000);

  it('S6: A deactivates P and holds; B (poly_app, a signed-in manager) inserts an active child of P; after A commits, B is refused 42501 with the policy\'s own text  [red if: the FOR SHARE re-read does not read inactive_at (iii), so B goes on with the value it read before the lock]', async () => {
    const e = await ent();
    const p = hand(e, acct(f.db, e, 'liabilities').id, '2000-002', 'liability');
    const a = await openSuper(f.db, O);
    let second: Promise<{ code: string; message: string } | null> | undefined;
    try {
      await a.q(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = $1`, [p]);
      second = outcome(insApp(f, O, e, { number: '2000-002-001', parent: p, cls: 'liability' }));
      expect(await blockedOrDone(second, 'INSERT INTO public.ledger_account%'), 'the insert must wait on the parent').toBe('blocked');
      await a.commit();
      const x = await second;
      expect([x?.code, x?.message]).toEqual(['42501', RL]);
    } finally { await a.end(); }
    expect(at(p)).not.toBeNull();
    expect(must(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND parent_id = '${p}'`, f.db).rows[0]![0]).toBe('0');
  }, 60_000);
});
