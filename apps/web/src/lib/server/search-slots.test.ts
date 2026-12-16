// POLY-225 SC5 (a, b) (ruling.md §4 @ c5a0a87f5; security.md SC5; test-seam.md §1 addendum): the in-memory search slots. Per account 1
// running and at most 3 waiting, first in first out; process-wide 3 running and at most 20 waiting; an aborted waiting request leaves the
// queue and never runs; a 5th from one account while 4 are held is too_many; beyond the process queue is busy. Waiting happens before any
// connection is taken, so `fn` here stands for the whole database read. Titles end [red if: <wrong build>].
import { describe, expect, it } from 'vitest';
import { SearchSlotRefused, createSearchSlots, searchSlots, slotCounts } from './search-slots';

type Held = { release: () => void; ran: Promise<void> };
/** A fn that records its start and holds until released. */
function holder(log: string[], name: string): { fn: () => Promise<string>; h: Held } {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const ran = new Promise<void>((r) => { started = r; });
  return { fn: async () => { log.push(name); started(); await gate; return name; }, h: { release, ran } };
}
const tick = () => new Promise((r) => setTimeout(r, 20));
const live = () => new AbortController().signal;
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'resolved'; } catch (e) { return e instanceof SearchSlotRefused ? e.code : `other:${(e as Error)?.name}`; }
};

describe('the defaults (§4)', () => {
  it('the route\'s module-level slots exist; a fresh set takes the ruled defaults  [red if: the module or the export is missing]', () => {
    expect(typeof searchSlots.run).toBe('function');
    expect(typeof createSearchSlots().run).toBe('function');
  });
  it('slotCounts(accountId) reads the module-level slots: running and waiting for that account (ruling §6 clarification)', async () => {
    const log: string[] = [];
    const a = holder(log, 'x1');
    const b = holder(log, 'x2');
    const pa = searchSlots.run('acct-counts', live(), a.fn);
    const pb = searchSlots.run('acct-counts', live(), b.fn);
    await tick();
    expect(slotCounts('acct-counts')).toEqual({ running: 1, waiting: 1 });
    expect(slotCounts('acct-nobody')).toEqual({ running: 0, waiting: 0 });
    a.h.release();
    await tick();
    expect(slotCounts('acct-counts')).toEqual({ running: 1, waiting: 0 });
    b.h.release();
    await Promise.all([pa, pb]);
    expect(slotCounts('acct-counts')).toEqual({ running: 0, waiting: 0 });
  });
});

describe('(b) per account: 1 running, 3 waiting, the 5th too_many', () => {
  it('runs one at a time per account, in arrival order; the 5th while 4 are held is refused at once  [red if: no per-account cap]', async () => {
    const s = createSearchSlots();
    const log: string[] = [];
    const hs = ['a1', 'a2', 'a3', 'a4'].map((n) => holder(log, n));
    const ps = hs.map((x) => s.run('acct-A', live(), x.fn));
    await tick();
    expect(log).toEqual(['a1']);
    const fifth = holder(log, 'a5');
    expect(await codeOf(s.run('acct-A', live(), fifth.fn))).toBe('too_many');
    expect(log).toEqual(['a1']);
    for (const [i, x] of hs.entries()) { x.h.release(); await tick(); expect(log).toEqual(hs.slice(0, Math.min(i + 2, 4)).map((_, j) => `a${j + 1}`)); }
    expect(await Promise.all(ps)).toEqual(['a1', 'a2', 'a3', 'a4']);
  });
  it('another account is not queued behind A (only the process cap is shared)', async () => {
    const s = createSearchSlots();
    const log: string[] = [];
    const a = holder(log, 'a');
    const b = holder(log, 'b');
    const pa = s.run('acct-A', live(), a.fn);
    const pb = s.run('acct-B', live(), b.fn);
    await tick();
    expect(log.sort()).toEqual(['a', 'b']);
    a.h.release(); b.h.release();
    await Promise.all([pa, pb]);
  });
  it('a slot is freed when fn throws, and the error is the caller\'s  [red if: a failure leaks the slot]', async () => {
    const s = createSearchSlots();
    await expect(s.run('acct-A', live(), async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await s.run('acct-A', live(), async () => 'next')).toBe('next');
  });
});

describe('(b) process-wide: 3 running, 20 waiting, then busy', () => {
  it('a 4th account waits while 3 run, and runs when one ends  [red if: no process cap, or the 4th refused]', async () => {
    const s = createSearchSlots();
    const log: string[] = [];
    const hs = ['p1', 'p2', 'p3', 'p4'].map((n) => holder(log, n));
    const ps = hs.map((x, i) => s.run(`acct-${i}`, live(), x.fn));
    await tick();
    expect(log).toEqual(['p1', 'p2', 'p3']);
    hs[1]!.h.release();
    await tick();
    expect(log).toEqual(['p1', 'p2', 'p3', 'p4']);
    for (const x of hs) x.h.release();
    await Promise.all(ps);
  });
  it('with 3 running and 20 waiting the next is busy; nothing beyond 3 ever runs at once  [red if: the process queue is unbounded]', async () => {
    const s = createSearchSlots();
    const log: string[] = [];
    let running = 0;
    let max = 0;
    const gates: (() => void)[] = [];
    const fn = (n: string) => async () => { log.push(n); running++; max = Math.max(max, running); await new Promise<void>((r) => gates.push(r)); running--; return n; };
    const ps = Array.from({ length: 23 }, (_, i) => s.run(`acct-${i}`, live(), fn(`q${i}`)));
    await tick();
    expect(log).toHaveLength(3);
    expect(await codeOf(s.run('acct-over', live(), fn('over')))).toBe('busy');
    while (log.length < 23 || gates.length) { gates.splice(0).forEach((g) => g()); await tick(); }
    await Promise.all(ps);
    expect(max).toBe(3);
  });
});

describe('(a) an aborted waiting request never runs', () => {
  it('its fn is never called; it rejects; the request behind it runs next  [red if: an aborted request still runs or blocks the queue]', async () => {
    const s = createSearchSlots();
    const log: string[] = [];
    const first = holder(log, 'first');
    const pf = s.run('acct-A', live(), first.fn);
    await tick();
    const ac = new AbortController();
    const gone = holder(log, 'gone');
    const pg = s.run('acct-A', ac.signal, gone.fn);
    const behind = holder(log, 'behind');
    const pb = s.run('acct-A', live(), behind.fn);
    ac.abort();
    expect(await codeOf(pg)).not.toBe('resolved');
    first.h.release();
    await tick();
    expect(log).toEqual(['first', 'behind']);
    behind.h.release();
    await Promise.all([pf, pb]);
  });
  it('an aborted request frees its waiting place: after it, 3 more may wait for the account  [red if: the aborted place is still counted]', async () => {
    const s = createSearchSlots();
    const log: string[] = [];
    const first = holder(log, 'first');
    const pf = s.run('acct-A', live(), first.fn);
    await tick();
    const ac = new AbortController();
    const pg = s.run('acct-A', ac.signal, holder(log, 'gone').fn).catch(() => 'aborted');
    ac.abort();
    await pg;
    const rest = ['w1', 'w2', 'w3'].map((n) => holder(log, n));
    const pr = rest.map((x) => s.run('acct-A', live(), x.fn));
    expect(await codeOf(s.run('acct-A', live(), holder(log, 'w4').fn))).toBe('too_many');
    first.h.release();
    for (const x of rest) { await tick(); x.h.release(); }
    await Promise.all([pf, ...pr]);
    expect(log).toEqual(['first', 'w1', 'w2', 'w3']);
  });
  it('a request whose signal is already aborted never runs and takes no place', async () => {
    const s = createSearchSlots();
    const ac = new AbortController();
    ac.abort();
    let called = false;
    await expect(s.run('acct-A', ac.signal, async () => { called = true; })).rejects.toBeDefined();
    expect(called).toBe(false);
    expect(await s.run('acct-A', live(), async () => 'ok')).toBe('ok');
  });
});
