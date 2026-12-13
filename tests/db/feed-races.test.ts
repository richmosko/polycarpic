// POLY-220 SC5 / T6 (ruling §3.4, §3.5; seceng PC4): the guard and the definers take FOR UPDATE on app.entity_write_seq as their first read, so a hand write and
// a feed write on one entity are put in order. Two connections, both orders, each with lock_timeout = '500ms': the second is refused 55P03 while the first holds,
// and after the first commits the retry is refused for the rule's own reason. A pair under REPEATABLE READ ends in a refusal or 40001, never two commits.
// Red on the fault: a BEFORE guard or definer that reads before it locks lets the second commit once the first commits.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { open, type Conn } from './helpers/founder';
import { sessionWithHandle } from './helpers/handle';
import { one, world, type World } from './helpers/posting';
import { plantRange, T220, unfed, type Fed } from './helpers/feeds';
import { connect, disconnect } from './helpers/web-api';

const MAP = 'SELECT app.map_provider_account($1, $2, $3, $4::date)';
let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); }, 120_000);
afterAll(() => disconnect());

const LOCK = '55P03';
/** A poly_app transaction as `user` on a session whose step-up is fresh (the definers ask for it). */
const asFresh = async (user: string, o: Parameters<typeof open>[2] = {}): Promise<Conn> => open(db, { role: 'poly_app', user, session: sessionWithHandle(db, user, { fresh: true }).id }, o);
const asPlain = async (user: string, o: Parameters<typeof open>[2] = {}): Promise<Conn> => open(db, { role: 'poly_app', user }, o);
const caught = async (p: Promise<unknown>): Promise<{ code: string; message: string } | null> => p.then(() => null, (x: any) => ({ code: String(x?.code), message: String(x?.message) }));

/** An uncommitted hand entry on `account` dated `date`: the transaction is returned open, holding the entity's write sequence. */
async function holdHand(f: Fed, date: string): Promise<Conn> {
  const c = await asPlain(w.manager.id);
  const id = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, $2, 'race', 'manual') RETURNING id`, [w.e, date])).rows[0].id;
  await c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1), ($1, $2, 2, $4, 'USD', -1, -1)`, [id, w.e, f.account, w.income]);
  return c;
}
const withTimeout = async (c: Conn) => { await c.q(`SET LOCAL lock_timeout = '500ms'`); };

describe('a hand entry against a map, both orders', () => {
  it('hand first: the map waits and is refused 55P03; after the hand commits the retry is refused for the hand line (hand_entry_after)', async () => {
    const f = await unfed(w);
    const hand = await holdHand(f, '2026-04-10');
    const b = await asFresh(w.owner.id);
    await withTimeout(b);
    const first = await caught(b.q(MAP, [w.e, f.pa, f.custodial, '2026-04-10']));
    expect(first?.code, first?.message).toBe(LOCK);
    await b.end();
    expect(await hand.commit(), 'the hand entry commits').toBeNull();
    await hand.end();
    const r = await asFresh(w.owner.id);
    const retry = await caught(r.q(MAP, [w.e, f.pa, f.custodial, '2026-04-10']));
    expect([retry?.code, retry?.message]).toEqual(T220.HAND_AFTER(f.custodial, '2026-04-10'));
    await r.end();
    expect(one(db, `SELECT count(*) FROM public.custodial_feed_range WHERE custodial_account_id = '${f.custodial}'`), 'no range was written').toBe('0');
  });
  it('map first: a line dated on the new start waits and is refused 55P03; after the map commits the retry is refused as a covered day', async () => {
    const f = await unfed(w);
    const m = await asFresh(w.owner.id);
    await m.q(MAP, [w.e, f.pa, f.custodial, '2026-04-12']);
    const hand = await asPlain(w.manager.id);
    await withTimeout(hand);
    const first = await caught(holdHand2(hand, f, '2026-04-12'));
    expect(first?.code, first?.message).toBe(LOCK);
    await hand.end();
    expect(await m.commit(), 'the map commits').toBeNull();
    await m.end();
    const c = await asPlain(w.manager.id);
    const retry = await caught(holdHand2(c, f, '2026-04-12'));
    expect([retry?.code, retry?.message]).toEqual(T220.LINE_COVERED(f.account));
    await c.end();
  });
});

/** The same two inserts on a connection that is already open (so its lock_timeout holds). */
async function holdHand2(c: Conn, f: Fed, date: string): Promise<void> {
  const id = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, $2, 'race', 'manual') RETURNING id`, [w.e, date])).rows[0].id;
  await c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1), ($1, $2, 2, $4, 'USD', -1, -1)`, [id, w.e, f.account, w.income]);
}

describe('a hand entry against a move earlier, both orders', () => {
  const MOVE_SQL = 'SELECT app.move_feed_start($1, $2, $3::date, $4)';
  const feed = async (): Promise<Fed> => { const f = await unfed(w); plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-05-20' }); return f; };
  it('hand first (dated before the feed): the move to that day is refused 55P03, then, after the commit, hand_entry_after', async () => {
    const f = await feed();
    const hand = await holdHand(f, '2026-05-05');
    const b = await asFresh(w.owner.id);
    await withTimeout(b);
    const first = await caught(b.q(MOVE_SQL, [w.e, f.custodial, '2026-05-05', 'race']));
    expect(first?.code, first?.message).toBe(LOCK);
    await b.end();
    expect(await hand.commit()).toBeNull();
    await hand.end();
    const r = await asFresh(w.owner.id);
    const retry = await caught(r.q(MOVE_SQL, [w.e, f.custodial, '2026-05-05', 'race']));
    expect([retry?.code, retry?.message]).toEqual(T220.HAND_AFTER(f.custodial, '2026-05-05'));
    await r.end();
  });
  it('move first: a hand line on a day the move now covers waits and is refused 55P03; after the move commits it is refused as a covered day', async () => {
    const f = await feed();
    const m = await asFresh(w.owner.id);
    await m.q(MOVE_SQL, [w.e, f.custodial, '2026-05-01', 'race']);
    const hand = await asPlain(w.manager.id);
    await withTimeout(hand);
    const first = await caught(holdHand2(hand, f, '2026-05-03'));
    expect(first?.code, first?.message).toBe(LOCK);
    await hand.end();
    expect(await m.commit()).toBeNull();
    await m.end();
    const c = await asPlain(w.manager.id);
    const retry = await caught(holdHand2(c, f, '2026-05-03'));
    expect([retry?.code, retry?.message]).toEqual(T220.LINE_COVERED(f.account));
    await c.end();
  });
});

describe('the guard locks for itself (seceng condition 1)', () => {
  it('a superuser insert that overlaps, while a definer call holds the lock, is refused 55P03; after the definer commits the same insert is refused (overlap)', async () => {
    const f = await unfed(w);
    const m = await asFresh(w.owner.id);
    await m.q(MAP, [w.e, f.pa, f.custodial, '2026-06-01']); // holds the write sequence
    const s = await open(db, { role: 'super' });
    await s.q(`SET LOCAL lock_timeout = '500ms'`);
    const insert = async (c: Conn) => { await c.q('SET LOCAL ROLE poly_journal'); return c.q(`INSERT INTO public.custodial_feed_range (entity_id, custodial_account_id, feed_id, kind, starts_on, actor_user_id) VALUES ($1, $2, gen_random_uuid(), 'started', DATE '2026-06-05', $3)`, [w.e, f.custodial, w.owner.id]); };
    const first = await caught(insert(s));
    expect(first?.code, first?.message).toBe(LOCK);
    await s.end();
    expect(await m.commit()).toBeNull();
    await m.end();
    const s2 = await open(db, { role: 'super' });
    const retry = await caught(insert(s2));
    expect(retry?.code, retry?.message).toBe('23514');
    expect(retry?.message).toMatch(/overlap|already has an open feed|feed version is not valid/);
    await s2.end();
  });
});

describe('REPEATABLE READ pair: a refusal or 40001, never two commits', () => {
  /** What every backend of this database is doing: printed when the pair does not finish, so a hang names its waiter. */
  async function dump(): Promise<string> {
    const s = await open(db, { role: 'super' });
    const act = (await s.q(`SELECT pid, state, wait_event_type, wait_event, left(query, 90) AS query FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid() ORDER BY pid`, [db])).rows;
    const locks = (await s.q(`SELECT l.pid, l.locktype, l.mode, l.granted, c.relname FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation WHERE l.pid IN (SELECT pid FROM pg_stat_activity WHERE datname = $1) AND l.pid <> pg_backend_pid() AND (NOT l.granted OR l.locktype = 'relation' AND c.relname = 'entity_write_seq')`, [db])).rows;
    await s.end();
    return `activity ${JSON.stringify(act)}\nlocks ${JSON.stringify(locks)}`;
  }
  const bounded = async <T>(label: string, p: Promise<T>): Promise<T> => {
    let t: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, rej) => { t = setTimeout(async () => rej(new Error(`${label} did not finish in 8 s\n${await dump()}`)), 8000); });
    try { return await Promise.race([p, timeout]); } finally { clearTimeout(t); }
  };
  it('a map and a hand entry on the same day, both repeatable read: at most one commits', async () => {
    const f = await unfed(w);
    const hand = await asPlain(w.manager.id, { isolation: 'REPEATABLE READ' });
    const m = await asFresh(w.owner.id, { isolation: 'REPEATABLE READ' });
    for (const c of [hand, m]) { await c.q(`SET LOCAL lock_timeout = '500ms'`); await c.q(`SET LOCAL statement_timeout = '5s'`); }
    const a = await bounded('the hand entry', caught(holdHand2(hand, f, '2026-07-01')));
    const b = await bounded('the map', caught(m.q(MAP, [w.e, f.pa, f.custodial, '2026-07-01'])));
    const ca = a === null ? await bounded('the hand commit', hand.commit()) : a;
    const cb = b === null ? await bounded('the map commit', m.commit()) : b;
    await hand.end();
    await m.end();
    const commits = [ca === null, cb === null].filter(Boolean).length;
    expect(commits, `hand ${JSON.stringify(ca)}, map ${JSON.stringify(cb)}: never two commits`).toBeLessThanOrEqual(1);
    for (const x of [ca, cb]) if (x !== null) expect(['55P03', '40001', '23514'], JSON.stringify(x)).toContain((x as { code: string }).code);
    const ranges = Number(one(db, `SELECT count(*) FROM public.custodial_feed_range WHERE custodial_account_id = '${f.custodial}'`));
    const lines = Number(one(db, `SELECT count(*) FROM public.journal_line WHERE account_id = '${f.account}'`));
    expect(ranges + (lines > 0 ? 1 : 0), 'the database holds a feed or a hand line on that day, not both').toBeLessThanOrEqual(1);
  }, 30_000);
});
