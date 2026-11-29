// POLY-170 (ruling R1-R3, R4.1; seceng H5, H8, H11, H22). The limiter in front of scrypt, with stub runs: no database, no scrypt.
// The routes are in tests/db/auth-hash-busy.test.ts. Titles end with [red if: <mutation>].
//
// Names the ruling gives: HASH_CAP, HASH_QUEUE, HASH_PER_ADDRESS, HASH_WAIT_MS, HASH_RETRY_AFTER_S, busyResponse().
// Names the ruling does not give (this file defines them; AuthInput.hashLimiter takes the same object):
//   createHashLimiter({ cap?, queue?, perAddress?, waitMs?, hash?, verify?, log? }) -> HashLimiter
//     each option defaults to its constant; hash/verify default to the library's own; log(event, fields) defaults to a JSON line on stderr.
//   HashLimiter.admit(key, signal?) -> HashTicket | null        step 1; null = no ticket free. `signal` is the request's disconnect.
//   HashLimiter.withTicket(ticket, fn)                           carries the ticket to the runs inside fn (AsyncLocalStorage).
//   HashLimiter.hash(password) / .verify({ hash, password })     step 2; what authOptions installs as emailAndPassword.password.
//   HashLimiter.stats() -> { tickets, running, waiting }
//   HashTicket.release()                                         idempotent.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HASH_CAP, HASH_PER_ADDRESS, HASH_QUEUE, HASH_RETRY_AFTER_S, HASH_WAIT_MS, busyResponse, createHashLimiter } from './hash-limit.ts';

/** Runs that stay open until the test ends them; `peak` is the most that were open at once. */
function stub() {
  const open: { id: string; end: () => void; fail: () => void }[] = [];
  const started: string[] = [];
  const s = { active: 0, peak: 0, started, open };
  const run = <T>(id: string, value: T) =>
    new Promise<T>((resolve, reject) => {
      started.push(id);
      s.peak = Math.max(s.peak, ++s.active);
      const done = () => {
        s.active--;
        open.splice(open.findIndex((o) => o.id === id), 1);
      };
      open.push({ id, end: () => { done(); resolve(value); }, fail: () => { done(); reject(new Error(`qa: ${id} threw`)); } });
    });
  return Object.assign(s, {
    hash: (pw: string) => run(pw, `h:${pw}`),
    verify: (a: { hash: string; password: string }) => run(a.password, true),
    /** Ends open runs, oldest first, until none is left; each end lets the next waiter start. */
    async drain() {
      for (let i = 0; i < 100; i++) {
        await tick();
        if (open.length === 0) return;
        open[0]!.end();
      }
    },
  });
}
const tick = () => new Promise<void>((r) => setImmediate(r));
type Outcome = { ok: true; value: unknown } | { ok: false; error: any };
/** Never leaves a rejection unhandled while the test drives the clock. */
const settle = (p: Promise<unknown>): Promise<Outcome> => p.then((value) => ({ ok: true, value }) as const, (error) => ({ ok: false, error }) as const);
const logs = () => {
  const lines: { event: string; fields: Record<string, unknown> }[] = [];
  return { lines, log: (event: string, fields: Record<string, unknown>) => void lines.push({ event, fields }) };
};
/** An admitted request that makes one run. The ticket stays held until `release`. */
function request(lim: ReturnType<typeof createHashLimiter>, key: string, id: string, signal?: AbortSignal) {
  const ticket = lim.admit(key, signal);
  if (!ticket) throw new Error(`qa: ${id} was not admitted`);
  return { ticket, out: settle(lim.withTicket(ticket, () => lim.hash(id))) };
}
/** Step 2's refusal: what better-call turns into a response, before handleAuthRequest swaps it for busyResponse(). */
function expectBusy(o: Outcome) {
  expect(o.ok, 'the run was refused').toBe(false);
  if (o.ok) return;
  expect(o.error).toMatchObject({ status: 'SERVICE_UNAVAILABLE', statusCode: 503, body: { code: 'AUTH_BUSY', message: 'AUTH_BUSY' } });
  expect(new Headers(o.error.headers).get('x-poly-busy')).toBe('1');
}

afterEach(() => vi.useRealTimers());

describe('R3: the constants and the one busy answer', () => {
  it('cap 2, queue 4, 2 per address, 2 s wait, Retry-After 2  [red if: a constant is changed without a new ruling]', () => {
    expect({ HASH_CAP, HASH_QUEUE, HASH_PER_ADDRESS, HASH_WAIT_MS, HASH_RETRY_AFTER_S }).toEqual({ HASH_CAP: 2, HASH_QUEUE: 4, HASH_PER_ADDRESS: 2, HASH_WAIT_MS: 2000, HASH_RETRY_AFTER_S: 2 });
  });
  it('H8: 503, the fixed body, exactly three headers, no cookie; the same bytes each time  [red if: a header is added or dropped, or Retry-After is computed from load]', async () => {
    const seen: string[] = [];
    for (const res of [busyResponse(), busyResponse()]) {
      expect(res.status).toBe(503);
      expect([...res.headers].sort()).toEqual([['cache-control', 'no-store'], ['content-type', 'application/json'], ['retry-after', '2']]);
      expect(res.headers.getSetCookie()).toEqual([]);
      seen.push(await res.text());
    }
    expect(seen).toEqual(['{"code":"AUTH_BUSY","message":"AUTH_BUSY"}', '{"code":"AUTH_BUSY","message":"AUTH_BUSY"}']);
  });
});

describe('R2 step 1: tickets', () => {
  it('cap + queue tickets and no more; the next is refused at once; a released one is free again  [red if: admission is unbounded, or release does not free]', () => {
    const lim = createHashLimiter({ log: () => {} });
    const held = Array.from({ length: HASH_CAP + HASH_QUEUE }, (_, i) => lim.admit(`10.0.0.${i}`));
    expect(held.filter((t) => t === null)).toEqual([]);
    expect(lim.admit('10.0.0.99')).toBeNull();
    expect(lim.stats()).toEqual({ tickets: 6, running: 0, waiting: 0 });
    held[0]!.release();
    held[0]!.release(); // idempotent: a second release frees nothing more
    expect(lim.stats().tickets).toBe(5);
    expect(lim.admit('10.0.0.99')).not.toBeNull();
    expect(lim.admit('10.0.0.100')).toBeNull();
  });
  it('H15: at most 2 per key while others are admitted; the key frees with its ticket  [red if: no per-address share, or it is never given back]', () => {
    const lim = createHashLimiter({ log: () => {} });
    const a = [lim.admit('203.0.113.7'), lim.admit('203.0.113.7')];
    expect(a.every(Boolean)).toBe(true);
    expect(lim.admit('203.0.113.7')).toBeNull();
    expect(lim.admit('203.0.113.8'), 'another address').not.toBeNull();
    a[0]!.release();
    expect(lim.admit('203.0.113.7')).not.toBeNull();
    expect(lim.admit('203.0.113.7')).toBeNull();
  });
});

describe('R2 step 2: run slots', () => {
  it('H5: never more than 2 runs at once over 6 admitted requests, in arrival order, and all finish  [red if: the cap is raised or removed, or the queue is not first in first out]', async () => {
    const s = stub();
    const lim = createHashLimiter({ hash: s.hash, verify: s.verify, log: () => {} });
    const all = Array.from({ length: 6 }, (_, i) => request(lim, `a${i}`, `r${i}`));
    await tick();
    expect(s.active).toBe(2);
    expect(lim.stats()).toEqual({ tickets: 6, running: 2, waiting: 4 });
    await s.drain();
    expect((await Promise.all(all.map((r) => r.out))).map((o) => o.ok && o.value)).toEqual(['h:r0', 'h:r1', 'h:r2', 'h:r3', 'h:r4', 'h:r5']);
    expect(s.started).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5']);
    expect(s.peak).toBe(2);
    for (const r of all) r.ticket.release();
    expect(lim.stats()).toEqual({ tickets: 0, running: 0, waiting: 0 });
  });
  it('H1: verify takes the same slots as hash, and both pass the inner result through  [red if: verify bypasses the cap]', async () => {
    const s = stub();
    const lim = createHashLimiter({ hash: s.hash, verify: s.verify, log: () => {} });
    const mixed = Array.from({ length: 6 }, (_, i) => {
      const t = lim.admit(`a${i}`)!;
      return settle(lim.withTicket(t, () => (i % 2 ? lim.verify({ hash: 'x', password: `v${i}` }) : lim.hash(`h${i}`))));
    });
    await tick();
    expect(s.active).toBe(2);
    await s.drain();
    expect((await Promise.all(mixed)).map((o) => o.ok && o.value)).toEqual(['h:h0', true, 'h:h2', true, 'h:h4', true]);
    expect(s.peak).toBe(2);
  });
  it("two runs inside one ticket, one after the other (change-password), both succeed  [red if: a ticket is spent by its first run, so the second is unadmitted]", async () => {
    const s = stub();
    const l = logs();
    const lim = createHashLimiter({ hash: s.hash, verify: s.verify, log: l.log });
    const t = lim.admit('a')!;
    const both = settle(lim.withTicket(t, async () => [await lim.hash('new'), await lim.verify({ hash: 'x', password: 'old' })]));
    await s.drain();
    expect(await both).toEqual({ ok: true, value: ['h:new', true] });
    expect(lim.stats()).toEqual({ tickets: 1, running: 0, waiting: 0 });
    expect(l.lines).toEqual([]);
  });
  it('H5: a run that throws gives its slot back; the waiter behind it starts and the error is the caller\'s own  [red if: the slot is released only on success]', async () => {
    const s = stub();
    const lim = createHashLimiter({ hash: s.hash, log: () => {} });
    const all = Array.from({ length: 4 }, (_, i) => request(lim, `a${i}`, `r${i}`));
    await tick();
    s.open[0]!.fail();
    s.open[0]!.fail(); // r1: both slots have now thrown once
    await tick();
    expect(s.started).toEqual(['r0', 'r1', 'r2', 'r3']);
    const first = await all[0]!.out;
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.error.message).toBe('qa: r0 threw');
    await s.drain();
    expect((await all[3]!.out).ok).toBe(true);
    expect(lim.stats().running).toBe(0);
  });
});

describe('H11: a waiter that expires or whose client leaves never runs', () => {
  it('past 2 s a waiter gets the busy refusal, leaves the queue, and does not start when a slot frees later  [red if: no deadline, or the expired waiter stays queued]', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    const s = stub();
    const lim = createHashLimiter({ hash: s.hash, log: () => {} });
    const all = Array.from({ length: 3 }, (_, i) => request(lim, `a${i}`, `r${i}`));
    let third: Outcome | undefined;
    void all[2]!.out.then((o) => (third = o));
    await vi.advanceTimersByTimeAsync(HASH_WAIT_MS - 1);
    expect(third, 'still waiting just before the deadline').toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(third).toBeDefined();
    expectBusy(third!);
    expect(lim.stats()).toEqual({ tickets: 3, running: 2, waiting: 0 });
    all[2]!.ticket.release();
    for (const o of [...s.open]) o.end();
    await vi.advanceTimersByTimeAsync(1);
    expect(s.started).toEqual(['r0', 'r1']);
    expect(lim.stats()).toEqual({ tickets: 2, running: 0, waiting: 0 });
  });
  it('control: a slot that frees just inside the deadline is taken, and a running run has no deadline  [red if: every waiter is refused, or the deadline also cuts a running hash]', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    const s = stub();
    const lim = createHashLimiter({ hash: s.hash, log: () => {} });
    const all = Array.from({ length: 3 }, (_, i) => request(lim, `a${i}`, `r${i}`));
    await vi.advanceTimersByTimeAsync(HASH_WAIT_MS - 1);
    s.open[0]!.end();
    await vi.advanceTimersByTimeAsync(HASH_WAIT_MS * 3);
    expect(s.started).toEqual(['r0', 'r1', 'r2']);
    for (const o of [...s.open]) o.end();
    expect((await Promise.all(all.map((r) => r.out))).every((o) => o.ok)).toBe(true);
  });
  it('an abort while waiting frees the queue place at once; the run never starts and the one behind moves up  [red if: the request signal is ignored]', async () => {
    const s = stub();
    const lim = createHashLimiter({ hash: s.hash, log: () => {} });
    const gone = new AbortController();
    const a = [request(lim, 'a0', 'r0'), request(lim, 'a1', 'r1')];
    const left = request(lim, 'a2', 'r2', gone.signal);
    const behind = request(lim, 'a3', 'r3');
    await tick();
    expect(lim.stats().waiting).toBe(2);
    gone.abort();
    expect((await left.out).ok).toBe(false);
    expect(lim.stats().waiting).toBe(1);
    left.ticket.release();
    expect(lim.stats().tickets).toBe(3);
    await s.drain();
    expect(s.started).toEqual(['r0', 'r1', 'r3']);
    expect((await Promise.all([...a, behind].map((r) => r.out))).every((o) => o.ok)).toBe(true);
  });
  it('a request already aborted when its run is reached starts nothing, even with a slot free  [red if: the signal is only watched once queued]', async () => {
    const s = stub();
    const lim = createHashLimiter({ hash: s.hash, log: () => {} });
    const gone = new AbortController();
    const t = lim.admit('a', gone.signal)!;
    gone.abort();
    const out = settle(lim.withTicket(t, () => lim.hash('late')));
    await tick();
    await s.drain();
    expect((await out).ok).toBe(false);
    expect(s.started).toEqual([]);
    expect(lim.stats().running).toBe(0);
  });
});

describe('R2: a run with no ticket is still bounded', () => {
  it('it takes a ticket on the spot, logs auth.hash_unadmitted, and gives the ticket back  [red if: an unadmitted run bypasses the limiter, or is silent]', async () => {
    const s = stub();
    const l = logs();
    const lim = createHashLimiter({ hash: s.hash, log: l.log });
    const out = settle(lim.hash('loose'));
    await tick();
    expect(lim.stats()).toEqual({ tickets: 1, running: 1, waiting: 0 });
    await s.drain();
    expect(await out).toEqual({ ok: true, value: 'h:loose' });
    expect(lim.stats()).toEqual({ tickets: 0, running: 0, waiting: 0 });
    expect(l.lines.map((x) => x.event)).toEqual(['auth.hash_unadmitted']);
    expect(JSON.stringify(l.lines)).not.toContain('loose');
  });
  it('12 unadmitted runs at once: never more than 2 running, 2 holding tickets (one shared key), the rest refused  [red if: unadmitted runs have no per-key share or no cap]', async () => {
    const s = stub();
    const l = logs();
    const lim = createHashLimiter({ hash: s.hash, log: l.log });
    const outs = Array.from({ length: 12 }, (_, i) => settle(lim.hash(`u${i}`)));
    await tick();
    expect(lim.stats().tickets).toBe(HASH_PER_ADDRESS);
    await s.drain();
    const done = await Promise.all(outs);
    expect(done.filter((o) => o.ok)).toHaveLength(HASH_PER_ADDRESS);
    for (const o of done.filter((o) => !o.ok)) expectBusy(o);
    expect(s.peak).toBeLessThanOrEqual(HASH_CAP);
    expect(l.lines.filter((x) => x.event === 'auth.hash_unadmitted')).toHaveLength(12);
  });
  it('with every ticket held, an unadmitted run is refused and starts nothing  [red if: it runs outside the 6-ticket bound]', async () => {
    const s = stub();
    const lim = createHashLimiter({ hash: s.hash, log: () => {} });
    for (let i = 0; i < HASH_CAP + HASH_QUEUE; i++) lim.admit(`a${i}`);
    const out = settle(lim.hash('loose'));
    await tick();
    await s.drain();
    expectBusy(await out);
    expect(s.started).toEqual([]);
  });
});

describe('H22: one aggregate line a minute', () => {
  it('auth.busy carries the three counts and the peak waiting, nothing else, once per minute, and none while quiet  [red if: a line per refusal, an address or password in a line, or counts that carry over]', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    const s = stub();
    const l = logs();
    const lim = createHashLimiter({ hash: s.hash, log: l.log });
    const busy = () => l.lines.filter((x) => x.event === 'auth.busy');
    const all = [request(lim, '198.51.100.1', 'secret-a'), request(lim, '198.51.100.1', 'secret-b')];
    expect(lim.admit('198.51.100.1')).toBeNull(); // per_address
    for (let i = 0; i < 4; i++) all.push(request(lim, `198.51.100.${10 + i}`, `secret-${i}`));
    for (let i = 0; i < 3; i++) expect(lim.admit(`198.51.100.${50 + i}`)).toBeNull(); // queue_full
    await vi.advanceTimersByTimeAsync(HASH_WAIT_MS); // the four waiters expire: deadline
    for (const o of [...s.open]) o.end();
    for (const r of all) r.ticket.release();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(busy().map((x) => x.fields)).toEqual([{ queue_full: 3, deadline: 4, per_address: 1, peak_waiting: 4 }]);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(busy(), 'a quiet minute logs nothing').toHaveLength(1);
    const again = [lim.admit('x'), lim.admit('x')];
    expect(lim.admit('x')).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(busy()[1]?.fields).toEqual({ queue_full: 0, deadline: 0, per_address: 1, peak_waiting: 0 });
    for (const t of again) t!.release();
    expect(JSON.stringify(l.lines)).not.toMatch(/198\.51|secret/);
  });
});
