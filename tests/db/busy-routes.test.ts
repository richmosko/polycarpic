// POLY-190 C6 (ruling §2 "55P03 is busy", seceng S5): a lock wait is bounded, and a route that times out on an entity's counter or write-sequence
// lock answers 409 {code:"busy"}. The clone's poly_app logins take lock_timeout = 200ms (ALTER ROLE … IN DATABASE, so no other file sees it),
// set before the pool connects. A second session (the superuser, no identity) holds the lock. Titles end [red if: <fault>].
// S5: a caller with no seat never reaches a lock; the answer equals the unlocked answer and comes back at once.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedFrom, fedWorld, moveRoute } from './helpers/feeds';
import { openSuper } from './helpers/ledger';
import { pair, postEntryRoute } from './helpers/manual';
import { asUser, count, debit, one, post, raw, rowRef, statusOf, type World } from './helpers/posting';
import { must } from './helpers/pg';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

let db: string;
let w: World;
beforeAll(async () => {
  db = cloneMigrated();
  must(`ALTER ROLE poly_app IN DATABASE "${db}" SET lock_timeout = '200ms'`, db);
  connect(db);
  w = await fedWorld(db); // a feed range over the bank row's day, so drafts/post reaches the lock (a bare world answers in_hand_range first)
});
afterAll(() => disconnect());

const BUSY = refused(409, 'busy');
const show = (a: { status: number; body: unknown }) => ({ status: a.status, body: a.body });
type Lock = 'counter' | 'write sequence';
/** A superuser transaction holding the entity's counter row or write-sequence row FOR UPDATE until `end`. */
async function holding(lock: Lock) {
  const tx = await openSuper(db, null, null);
  await tx.q(lock === 'counter' ? 'SELECT 1 FROM public.entity_journal_counter WHERE entity_id = $1 FOR UPDATE' : 'SELECT 1 FROM app.entity_write_seq WHERE entity_id = $1 FOR UPDATE', [w.e]);
  return tx;
}
/** Run `fn` while `lock` is held; the holder rolls back after. Returns the answer and how long it took. */
async function whileHeld<T>(lock: Lock, fn: () => Promise<T>): Promise<{ a: T; ms: number }> {
  const tx = await holding(lock);
  try {
    const t0 = Date.now();
    const a = await fn();
    return { a, ms: Date.now() - t0 };
  } finally { await tx.end(); }
}

describe('C6: a route that waits past lock_timeout on the counter or the write sequence answers 409 busy, and writes nothing', () => {
  it('drafts/post with the counter held: 409 busy; the row is still unposted  [red if: isBusy is not tested first in the route\'s catch (55P03 answers 500)]', async () => {
    const r = raw(w);
    const before = statusOf(db, r.id);
    const { a } = await whileHeld('counter', () => post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '84.20')] }));
    expect(refusal(a)).toEqual(BUSY);
    expect(statusOf(db, r.id)).toBe(before);
    expect(count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`)).toBe(0);
    // The control: free, the same post commits.
    const ok = await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '84.20')] });
    expect(ok.status, ok.text).toBe(200);
  });

  it('PATCH accounts/[accountId] {inactive: true} with the counter held: 409 busy; the account stays active  [red if: the lifecycle takes no counter lock on this transition, or 55P03 is not busy]', async () => {
    const made = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: one(db, `SELECT parent_id FROM public.ledger_account WHERE id = '${w.expenses}'`), name: 'Busy probe', taxTag: 'not_deductible' } });
    expect(made.status, made.text).toBe(201);
    const id: string = made.body.id;
    const { a } = await whileHeld('counter', () => api('PATCH', `/api/v1/entities/${w.e}/accounts/${id}`, { handle: w.manager.handle, body: { inactive: true } }));
    expect(refusal(a)).toEqual(BUSY);
    expect(one(db, `SELECT inactive_at IS NULL FROM public.ledger_account WHERE id = '${id}'`)).toBe('t');
    const ok = await api('PATCH', `/api/v1/entities/${w.e}/accounts/${id}`, { handle: w.manager.handle, body: { inactive: true } });
    expect(ok.status, ok.text).toBe(200);
  });

  it('custodial-accounts/[ca]/feed-start with the write sequence held: 409 busy; the feed start is unchanged  [red if: isBusy is not tested first in the route\'s catch]', async () => {
    const f = await fedFrom(w, '2026-03-10', 'busy');
    const start = () => one(db, `SELECT starts_on::text FROM public.custodial_feed_current WHERE custodial_account_id = '${f.custodial}'`);
    expect(start()).toBe('2026-03-10');
    const { a } = await whileHeld('write sequence', () => moveRoute(w, w.manager.handle, f.custodial, { date: '2026-03-01', reason: 'Busy probe' }));
    expect(refusal(a)).toEqual(BUSY);
    expect(start()).toBe('2026-03-10');
  });
});

describe('S5: busy reaches only a caller who already holds the seat', () => {
  // The two answers differ only if the seat check comes after a statement that waits on the lock.
  it('journal-entries POST by a non-member with the counter held: the same answer as unlocked (404 not_found), in under 1 s  [red if: the stamp\'s has_role check runs after the counter UPDATE, or the route writes before requireManager]', async () => {
    const body = { kind: 'entry', postingDate: '2026-01-15', description: 'Seat probe', lines: pair(w.expenses, w.income) };
    const free = await postEntryRoute(w, w.outsider, body);
    expect(show(free)).toEqual({ status: 404, body: { code: 'not_found' } });
    const { a, ms } = await whileHeld('counter', () => postEntryRoute(w, w.outsider, body));
    expect(show(a)).toEqual(show(free));
    expect(ms, 'no wait on the lock').toBeLessThan(1000);
  });

  it('custodial-accounts/[ca]/feed-start POST by a non-member with the write sequence held: the same answer as unlocked (404), in under 1 s  [red if: a statement that takes the write sequence runs before the seat check]', async () => {
    const f = await fedFrom(w, '2026-04-10', 'seat');
    const body = { date: '2026-04-01', reason: 'Seat probe' };
    const free = await moveRoute(w, w.outsider.handle, f.custodial, body);
    expect(free.status, free.text).toBe(404);
    const { a, ms } = await whileHeld('write sequence', () => moveRoute(w, w.outsider.handle, f.custodial, body));
    expect(show(a)).toEqual(show(free));
    expect(ms, 'no wait on the lock').toBeLessThan(1000);
  });

  it('the database alone: a non-member\'s journal_entry insert as poly_app with the counter held is refused 42501 at once, never 55P03  [red if: the stamp\'s has_role check is moved below the counter UPDATE]', async () => {
    const tx = await holding('counter');
    try {
      const t0 = Date.now();
      const x = await asUser(w.outsider, (q) => q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'seat', 'manual')`, [w.e]))
        .then(() => null, (e: any) => ({ code: String(e?.code ?? e?.cause?.code ?? ''), message: String(e?.cause?.message ?? e?.message) }));
      expect(x).toEqual({ code: '42501', message: 'new row violates row-level security policy for table "journal_entry"' });
      expect(Date.now() - t0).toBeLessThan(1000);
    } finally { await tx.end(); }
  });
});
