// POLY-225 SC5 (security.md @ 8a1782172; ruling.md §4 "One search in flight per account" @ c5a0a87f5), through the real route in this
// process. Server: per account 1 running and at most 3 waiting, first in first out; process-wide 3 running and at most 20 waiting; a
// waiting request whose request.signal aborts leaves the queue and never runs; a 5th from one account while 4 are held is 429 too_many;
// beyond the process queue is 503 busy; the 3 s statement_timeout is transaction-local, so a later request still runs under it and no
// pooled connection keeps it. The composer is gated by vi.mock (test-seam.md §1), so a held search keeps its slot and its connection.
// Serial (ops area): the in-flight caps are process-wide. Fixture identities: this file's fedWorld and "Cost <n>" viewers. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const gate = vi.hoisted(() => ({ hold: false, waiters: [] as (() => void)[], started: [] as string[], running: 0, maxRunning: 0 }));
vi.mock('../../packages/posting/src/search.ts', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.search as (tx: unknown, input: { q: string }) => Promise<unknown>;
  return {
    ...m,
    search: async (tx: unknown, input: { q: string }) => {
      gate.started.push(input.q);
      gate.running++;
      gate.maxRunning = Math.max(gate.maxRunning, gate.running);
      try {
        if (gate.hold) await new Promise<void>((r) => gate.waiters.push(r));
        return await real(tx, input);
      } finally { gate.running--; }
    },
  };
});

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  const { logStream } = await import('./helpers/web-log');
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});

import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, refusal, refused, signedIn, type Answer } from './helpers/web-api';
import { clearLog, logLines } from './helpers/web-log';
import { fedWorld } from './helpers/feeds';
import { must } from './helpers/pg';
import { one, type User, type World } from './helpers/posting';
import { postedBank, searchRoute, seat } from './helpers/search';

let db: string;
let w: World;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, what: string, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(10); }
}
const release = () => { gate.hold = false; for (const r of gate.waiters.splice(0)) r(); };
type Counts = { running: number; waiting: number };
/** search-slots.ts's read-only counts (ruling §6 clarification @ b27425256). */
const slotCounts = async (accountId: string): Promise<Counts> => {
  const m = (await import('../../apps/web/src/lib/server/search-slots.ts')) as { slotCounts?: (id: string) => Counts };
  expect(typeof m.slotCounts, 'search-slots.ts exports slotCounts(accountId)').toBe('function');
  return m.slotCounts!(accountId);
};
const viewer = (): User => { const u = signedIn(db); seat(w, u, 'viewer'); return u; };
/** Arrival order at the queue is the order a request reaches search-slots, after the hooks' own awaits: wait for each to be queued before the next. */
async function waitingReaches(accountId: string, n: number, what: string, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while ((await slotCounts(accountId)).waiting !== n) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(5); }
}

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  await postedBank(w, 'Cost Probe');
});
afterAll(async () => { release(); await disconnect(); });
beforeEach(() => { release(); gate.started = []; gate.running = 0; gate.maxRunning = 0; });

describe('per account: 1 running, 3 waiting, the 5th refused', () => {
  it('a 5th request from one account while 4 are held is 429 {code:"too_many"} at once; the 4 then run one at a time, in order  [red if: no per-account cap, or the queue holds connections]', async () => {
    const u = viewer();
    gate.hold = true;
    const held: Promise<Answer>[] = [searchRoute(u, { q: 'cost one' })];
    await until(() => gate.started.length === 1, 'the first search to run');
    for (const [i, q] of ['cost two', 'cost three', 'cost four'].entries()) { held.push(searchRoute(u, { q })); await waitingReaches(u.id, i + 1, `${q} to queue`); }
    await sleep(200);
    expect(gate.started, 'the three wait; none runs beside the first').toEqual(['cost one']);
    expect(await slotCounts(u.id)).toEqual({ running: 1, waiting: 3 });
    const fifth = await searchRoute(u, { q: 'cost five' });
    expect(refusal(fifth)).toEqual(refused(429, 'too_many'));
    expect(gate.started).toEqual(['cost one']);
    expect(await slotCounts(u.id), 'the refused 5th takes no place').toEqual({ running: 1, waiting: 3 });
    // one at a time: release each as it arrives
    gate.hold = false;
    for (const r of gate.waiters.splice(0)) r();
    const answers = await Promise.all(held);
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200]);
    expect(gate.started, 'first in, first out').toEqual(['cost one', 'cost two', 'cost three', 'cost four']);
    expect(gate.maxRunning, 'never two of one account at once').toBe(1);
    expect(await slotCounts(u.id)).toEqual({ running: 0, waiting: 0 });
  });
  it('a waiting request whose signal aborts leaves the queue and never runs, and logs one search.done with outcome aborted and no status; the next one behind it runs  [red if: an aborted request still runs]', async () => {
    const u = viewer();
    gate.hold = true;
    const first = searchRoute(u, { q: 'cost first' });
    await until(() => gate.started.length === 1, 'the first search to run');
    const ac = new AbortController();
    clearLog();
    const aborted = searchRoute(u, { q: 'cost aborted' }, { signal: ac.signal }).catch((e: unknown) => e);
    await waitingReaches(u.id, 1, 'the one to abort to queue');
    const behind = searchRoute(u, { q: 'cost behind' });
    await sleep(100);
    expect(await slotCounts(u.id)).toEqual({ running: 1, waiting: 2 });
    ac.abort();
    await sleep(100);
    expect(await slotCounts(u.id), 'the aborted one left the queue').toEqual({ running: 1, waiting: 1 });
    const lines = logLines().filter((l) => l.event === 'search.done' && l.outcome === 'aborted');
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toHaveProperty('status');
    release();
    expect((await first).status).toBe(200);
    expect((await behind).status).toBe(200);
    await aborted;
    expect(gate.started).toEqual(['cost first', 'cost behind']);
  });
});

describe('process-wide: 3 running, 20 waiting, then busy', () => {
  it('a 4th account waits while 3 run (no 429), and runs when one ends  [red if: no process cap, or the 4th refused]', async () => {
    const us = [viewer(), viewer(), viewer(), viewer()];
    gate.hold = true;
    const three = us.slice(0, 3).map((u, i) => searchRoute(u, { q: `cost p${i}` }));
    await until(() => gate.started.length === 3, 'three searches to run');
    const fourth = searchRoute(us[3]!, { q: 'cost p3' });
    await sleep(300);
    expect(gate.started.length, 'the 4th waits').toBe(3);
    expect(gate.maxRunning).toBe(3);
    release();
    expect((await Promise.all([...three, fourth])).map((a) => a.status)).toEqual([200, 200, 200, 200]);
    expect(gate.maxRunning, 'never more than 3 in the process').toBe(3);
  });
  it('while 3 are held, a ledger read GET still answers (the pool is not taken)  [red if: search holds more than 3 connections]', async () => {
    const us = [viewer(), viewer(), viewer(), viewer(), viewer()];
    gate.hold = true;
    const held = us.map((u, i) => searchRoute(u, { q: `cost pool${i}` }));
    await until(() => gate.started.length === 3, 'three searches to run');
    const read = await api('GET', `/api/v1/entities/${w.e}/chart`, { handle: w.manager.handle });
    expect(read.status, read.text).toBe(200);
    release();
    await Promise.all(held);
  });
  it('with 3 running and 20 waiting, the next request is 503 {code:"busy"}  [red if: the process queue is unbounded]', async () => {
    const us = Array.from({ length: 24 }, viewer);
    gate.hold = true;
    const held = us.slice(0, 23).map((u, i) => searchRoute(u, { q: `cost q${i}` }));
    await until(() => gate.started.length === 3, 'three searches to run');
    await sleep(300);
    const next = await searchRoute(us[23]!, { q: 'cost over' });
    expect(refusal(next)).toEqual(refused(503, 'busy'));
    release();
    expect((await Promise.all(held)).every((a) => a.status === 200)).toBe(true);
  }, 60_000);
});

describe('the 3 s statement_timeout is per transaction', () => {
  let original: string;
  beforeAll(() => { original = one(db, `SELECT pg_get_functiondef('app.visible_entities()'::regprocedure)`); });
  const slow = () => must(`CREATE OR REPLACE FUNCTION app.visible_entities() RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $f$ BEGIN PERFORM pg_catalog.pg_sleep(3.5); RETURN '{}'::uuid[]; END $f$;`, db);
  it('a request after a timed-out one is also cut at 3 s (503 search_timeout), and no pooled connection keeps a 3 s limit  [red if: a session-level SET, or set once]', async () => {
    slow();
    let a: Answer;
    let b: Answer;
    try {
      a = await searchRoute(w.manager, { q: 'cost slow' });
      b = await searchRoute(w.manager, { q: 'cost slow again' });
    } finally { must(original, db); }
    expect(refusal(a)).toEqual(refused(503, 'search_timeout'));
    expect(refusal(b)).toEqual(refused(503, 'search_timeout'));
    const { withSession } = await import('../../packages/db/src/index.ts');
    const { clientOf } = await import('../../packages/db/src/auth.ts');
    const seen = await Promise.all(Array.from({ length: 10 }, () => withSession(w.manager.handle, async (tx) => (await clientOf(tx as never).query('SHOW statement_timeout')).rows[0].statement_timeout as string)));
    for (const s of seen) expect(s).not.toBe('3s');
    expect((await searchRoute(w.manager, { q: 'cost probe' })).status).toBe(200);
  }, 60_000);
});
