// POLY-64c area (d): the worker's import poll (arch-ruling.md section 5; K6, K9, K11, RC8, W15). Unit: every collaborator is a stub that
// stands for a process or package boundary (the schedule read, withSystem, the opener, ingest), so only the poll's own wiring is tested.
// tests/db/import-poll.test.ts runs the same poll against a real database. Titles end [red if: <wrong build>]. Red today: the job does not exist.
// ASSUMED seams, all from the ruling and tests/types/seam.ts: buildJobs({mailer, origin, log}) in ./index.ts returns the job named
// 'import_poll' with everyMs 3_600_000; the poll reads @poly/db/schedule's readSchedule(), calls createOpener(binding) from @poly/secrets/open
// twice per target (purpose 'job_grant', then 'credential'), and calls withSystem('import_poll', target, grant, fn) from @poly/db.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const H = vi.hoisted(() => ({
  rows: [] as any[],
  bindings: [] as any[],
  grantBytes: new Map<string, Uint8Array>(), // connection id -> the buffer the grant opener hands out
  inside: { depth: 0 }, // > 0 while a grant opener's use callback is running
  withSystemCalls: [] as { job: string; target: any; grant: Uint8Array; insideUse: boolean }[],
  ingestCalls: [] as { opener: any; target: any; range: any }[],
  ingestImpl: null as null | ((o: { opener: any; target: any; range: any }) => Promise<unknown>),
  credentialUse: vi.fn(),
}));

vi.mock('../../../../packages/db/src/schedule.ts', () => ({ readSchedule: vi.fn(async () => H.rows) }));
vi.mock('../../../../packages/db/src/index.ts', async (orig) => ({
  ...((await orig()) as object),
  withSystem: vi.fn(async (job: string, target: any, grant: Uint8Array, fn: (tx: unknown) => Promise<unknown>) => {
    H.withSystemCalls.push({ job, target, grant, insideUse: H.inside.depth > 0 });
    return fn({ tx: 'stub' });
  }),
}));
vi.mock('../../../../packages/secrets/src/open.ts', () => ({
  createOpener: vi.fn(async (binding: any) => {
    H.bindings.push(binding);
    if (binding.purpose === 'job_grant') {
      return {
        kind: 'grant',
        use: async (_sealed: unknown, fn: (g: Uint8Array) => Promise<unknown>) => {
          const g = H.grantBytes.get(binding.connection_id) ?? new Uint8Array(32).fill(1);
          H.inside.depth++;
          try { return await fn(g); } finally { H.inside.depth--; g.fill(0); } // the real opener zeroes the plaintext when the callback settles
        },
      };
    }
    return { kind: 'credential', use: H.credentialUse };
  }),
}));
vi.mock('../../../../packages/import/src/ingest.ts', () => ({
  ingest: vi.fn(async (_tx: unknown, opener: any, target: any, range: any) => {
    H.ingestCalls.push({ opener, target, range });
    return H.ingestImpl ? H.ingestImpl({ opener, target, range }) : { batchId: 'b', inserted: 3, duplicate: 0 };
  }),
}));

const E1 = '00000000-0000-4000-8000-0000000000e1';
const E2 = '00000000-0000-4000-8000-0000000000e2';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const SEALED = (n: number) => ({ enc: new Uint8Array([n]), ciphertext: new Uint8Array([n, n]), key_id: 'k1', alg_version: 1 as const });
const row = (entityId: string, connectionId: string, n: number) => ({ entityId, connectionId, provider: 'fake', grant: SEALED(n) });
const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() });
const loadJob = async (log = logger()) => {
  const { buildJobs } = (await import('./index.ts')) as any;
  const job = buildJobs({ mailer: undefined, origin: 'https://app.qa.test', log }).find((j: any) => j.name === 'import_poll');
  return { job, log };
};
const allLogged = (log: ReturnType<typeof logger>) => JSON.stringify([log.info.mock.calls, log.warn.mock.calls, log.error.mock.calls, log.debug.mock.calls]);

// The first import of ./index.ts pulls in import, secrets and db and is billed to whichever test runs first: 6.2 s on the CI runner (run 47643179676), over the 5 s default.
// It is loaded once here, with its own stated timeout; no test's limit and no assertion changes.
beforeAll(async () => { await import('./index.ts'); }, 60_000);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  H.rows = [row(E1, C1, 1), row(E2, C2, 2)];
  H.bindings.length = 0; H.grantBytes.clear(); H.withSystemCalls.length = 0; H.ingestCalls.length = 0; H.ingestImpl = null; H.inside.depth = 0;
  H.credentialUse.mockReset();
});
afterEach(() => { vi.useRealTimers(); });

describe('the job', () => {
  it('is registered as import_poll with the ruled hourly interval  [red if: the job is missing from buildJobs or runs at another interval]', async () => {
    const { job } = await loadJob();
    expect(job).toBeDefined();
    expect(job.everyMs).toBe(3_600_000);
    expect(typeof job.run).toBe('function');
  });
});

describe('K6, K9: two openers per target, the grant opener never leaves the poll', () => {
  it('per target: a job_grant opener and a credential opener for the same connection, entity and provider  [red if: one opener, or the wrong purpose]', async () => {
    const { job } = await loadJob();
    await job.run();
    expect(H.bindings).toHaveLength(4);
    for (const [entity, conn] of [[E1, C1], [E2, C2]] as const) {
      const mine = H.bindings.filter((b) => b.connection_id === conn);
      expect(mine.map((b) => b.purpose).sort()).toEqual(['credential', 'job_grant']);
      for (const b of mine) expect(b).toMatchObject({ entity_id: entity, provider: 'fake', connection_id: conn });
    }
  });
  it('withSystem gets the job name, the target and the grant bytes the grant opener opened  [red if: the target is another connection, or the grant is a copy or a string]', async () => {
    const g1 = new Uint8Array(32).fill(0x11);
    H.grantBytes.set(C1, g1);
    const { job } = await loadJob();
    await job.run();
    const first = H.withSystemCalls.find((c) => c.target.connectionId === C1)!;
    expect(first.job).toBe('import_poll');
    expect(first.target).toEqual({ entityId: E1, connectionId: C1 });
    expect(first.grant, 'the same buffer, not a copy (W15, RC8)').toBe(g1);
    expect(first.insideUse, 'withSystem runs inside the grant opener callback').toBe(true);
  });
  it('ingest gets the credential opener and never the grant opener  [red if: the grant opener is passed on]', async () => {
    const { job } = await loadJob();
    await job.run();
    expect(H.ingestCalls).toHaveLength(2);
    for (const c of H.ingestCalls) expect(c.opener.kind).toBe('credential');
    expect(H.ingestCalls.map((c) => c.target)).toEqual([{ entityId: E1, connectionId: C1 }, { entityId: E2, connectionId: C2 }]);
  });
  it('the credential opener is never used by the poll itself: the fake source opens nothing  [red if: the poll opens a credential]', async () => {
    const { job } = await loadJob();
    await job.run();
    expect(H.credentialUse).not.toHaveBeenCalled();
  });
  it('the range is the last 30 days ending today  [red if: no range, or a range in the future or of another length]', async () => {
    const { job } = await loadJob();
    await job.run();
    const { from, to } = H.ingestCalls[0]!.range;
    expect(to).toBe('2026-12-06');
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    expect(days === 29 || days === 30, `${days} days`).toBe(true);
  });
  it('an empty schedule opens nothing and calls nothing  [red if: the poll runs a target-less pass]', async () => {
    H.rows = [];
    const { job } = await loadJob();
    await job.run();
    expect(H.bindings).toEqual([]);
    expect(H.withSystemCalls).toEqual([]);
    expect(H.ingestCalls).toEqual([]);
  });
});

describe('W15 and RC8: the grant stays in its callback', () => {
  it('after a normal run every buffer passed to withSystem is zero: the poll never copied or kept it  [red if: a copy survives the callback]', async () => {
    const { job } = await loadJob();
    await job.run();
    expect(H.withSystemCalls.length).toBeGreaterThan(0);
    for (const c of H.withSystemCalls) expect([...c.grant].every((b) => b === 0)).toBe(true);
  });
  it('a failing ingest writes the failed batch inside the same callback, with the same buffer, and the buffer is zero afterwards  [red if: a second grant is opened, or the buffer is held]', async () => {
    H.ingestImpl = async ({ target }) => { if (target.connectionId === C1) throw Object.assign(new Error('boom'), { name: 'ProviderDown', code: '08006' }); return { batchId: 'b', inserted: 1, duplicate: 0 }; };
    const g1 = new Uint8Array(32).fill(0x22);
    H.grantBytes.set(C1, g1);
    const { job } = await loadJob();
    await job.run().catch(() => {});
    const forC1 = H.withSystemCalls.filter((c) => c.target.connectionId === C1);
    expect(forC1, 'the failed run and its failed-batch write').toHaveLength(2);
    for (const c of forC1) { expect(c.grant).toBe(g1); expect(c.insideUse, 'inside the grant opener callback').toBe(true); }
    expect(H.bindings.filter((b) => b.purpose === 'job_grant' && b.connection_id === C1), 'the grant opener was created once').toHaveLength(1);
    expect([...g1].every((b) => b === 0), 'zero after the callback settled').toBe(true);
  });
  it('a target that fails does not stop the others  [red if: the first throw ends the run]', async () => {
    H.ingestImpl = async ({ target }) => { if (target.connectionId === C1) throw new Error('first target down'); return { batchId: 'b', inserted: 1, duplicate: 0 }; };
    const { job } = await loadJob();
    await job.run().catch(() => {});
    expect(H.ingestCalls.map((c) => c.target.connectionId)).toEqual([C1, C2]);
  });
});

describe('K11: what the poll logs', () => {
  // security-review.md @ 3dd4959d point 3: the closed log schema declares neither error_name nor sqlstate, so those keys were dropped and the line never carried the
  // error. The ruled form passes the error itself (err: e); the shared logger reduces it to { type, code } and is tested in packages/config/src/log.test.ts.
  it('a failure logs exactly { job, entity_id, connection_id, err } with err the thrown error itself, and no error_name or sqlstate key  [red if: the error is spread into fields the schema drops, or a message is passed]', async () => {
    const SECRET = 'leaky-message-4f9a';
    const thrown = Object.assign(new Error(SECRET), { name: 'RefusedByDb', code: '42501', detail: SECRET });
    H.ingestImpl = async () => { throw thrown; };
    const g = new Uint8Array(32).fill(0xab);
    H.grantBytes.set(C1, g);
    const { job, log } = await loadJob();
    await job.run().catch(() => {});
    const calls = log.error.mock.calls.filter((c: unknown[]) => c[0] === 'import_poll.target');
    expect(calls.length, 'positive control: the failure was logged at all, once per failed target').toBeGreaterThanOrEqual(1);
    const [event, fields] = calls.find((c: any[]) => c[1].connection_id === C1) as [string, Record<string, unknown>];
    expect(event).toBe('import_poll.target');
    expect(Object.keys(fields).sort(), 'exactly these four keys').toEqual(['connection_id', 'entity_id', 'err', 'job']);
    expect(fields).toMatchObject({ job: 'import_poll', entity_id: E1, connection_id: C1 });
    expect(fields.err, 'the error itself, so the logger reduces it').toBe(thrown);
    const text = allLogged(log);
    expect(text).not.toContain('abababab'); // the grant as hex
    expect(text).not.toContain(Buffer.from(g).toString('base64'));
  });
  it('a success logs no sealed bytes, no hash and no grant  [red if: the schedule row is logged whole]', async () => {
    const { job, log } = await loadJob();
    const out = await job.run();
    const text = allLogged(log) + JSON.stringify(out ?? null);
    expect(text).not.toMatch(/ciphertext|grant_hash|"enc"|alg_version/);
  });
});
