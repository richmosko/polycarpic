// POLY-64c area (d): the worker's import poll (arch-ruling.md section 5; K6, K9, K11, RC8, W15). Unit: every collaborator is a stub that
// stands for a process or package boundary (the schedule read, withSystem, the opener, ingest), so only the poll's own wiring is tested.
// tests/db/import-poll.test.ts runs the same poll against a real database. Titles end [red if: <wrong build>]. Red today: the job does not exist.
// ASSUMED seams, all from the ruling and tests/types/seam.ts: buildJobs({mailer, origin, log}) in ./index.ts returns the job named
// 'import_poll' with everyMs 60_000 (POLY-204 C6; was 3_600_000); the poll reads @poly/db/schedule's readSchedule(), calls createOpener(binding) from @poly/secrets/open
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
  flag: (): number => 0,
  attempts: null as null | { record: (...a: unknown[]) => void; latest: (...a: unknown[]) => Date | null },
}));

// POLY-204 SC6 (ruling §6): import-poll.ts's module-level attempt log would carry one test's attempts into the next (every test polls C1 and C2 at the
// same faked time), so the process-wide jobAttempts is a delegate to a log made fresh for each test from the real module.
vi.mock('./import-attempts.ts', async (orig) => ({
  ...((await orig()) as object),
  jobAttempts: { record: (...a: unknown[]) => H.attempts?.record(...a), latest: (...a: unknown[]) => H.attempts?.latest(...a) ?? null },
}));
vi.mock('../../../../packages/db/src/schedule.ts', () => ({ readSchedule: vi.fn(async () => H.rows), flagLostLinks: vi.fn(async () => H.flag()) }));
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
  ingest: vi.fn(async (_tx: unknown, opener: any, _transport: unknown, target: any, range: any) => {
    H.ingestCalls.push({ opener, target, range });
    return H.ingestImpl ? H.ingestImpl({ opener, target, range }) : { batchId: 'b', inserted: 3, duplicate: 0 };
  }),
}));

const E1 = '00000000-0000-4000-8000-0000000000e1';
const E2 = '00000000-0000-4000-8000-0000000000e2';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const SEALED = (n: number) => ({ enc: new Uint8Array([n]), ciphertext: new Uint8Array([n, n]), key_id: 'k1', alg_version: 1 as const });
// POLY-204 ruling §3: job_schedule's due facts, camelCased on ScheduleRow (the field names are this test's reading of the ruled columns).
// The default row was never run on a 6h schedule, so it is due: every pre-204 test below keeps its meaning.
const FACTS = { schedule: '6h', lastRunAt: null as Date | null, allowanceRunAt: null as Date | null, reserveRunAt: null as Date | null, syncRequested: false, firstImportPending: false };
const row = (entityId: string, connectionId: string, n: number, facts: Partial<typeof FACTS> = {}) => ({ entityId, connectionId, provider: 'fake', grant: SEALED(n), ...FACTS, ...facts });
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
  H.flag = () => 0;
  H.attempts = null;
});
beforeEach(async () => {
  try { H.attempts = (await vi.importActual<any>('./import-attempts.ts')).createAttemptLog(); } catch { H.attempts = null; } // absent before the build
});
afterEach(() => { vi.useRealTimers(); });

describe('the job', () => {
  it('is registered as import_poll with the 60 s tick (POLY-204 ruling C6)  [red if: the job is missing from buildJobs or keeps the hourly interval]', async () => {
    const { job } = await loadJob();
    expect(job).toBeDefined();
    expect(job.everyMs).toBe(60_000);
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

describe('POLY-193: links whose linker lost the seat are flagged at the start of the tick', () => {
  it('the count flagged is in the run\'s result, and absent at zero  [red if: the poll never calls flagLostLinks]', async () => {
    H.rows = [];
    H.flag = () => 2;
    const { job } = await loadJob();
    expect(await job.run()).toEqual({ targets: 0, polled: 0, failed: 0, flagged: 2 });
    H.flag = () => 0;
    expect(await job.run()).toEqual({ targets: 0, polled: 0, failed: 0 });
  });
  it('a flagging that throws is logged and the due targets are still polled  [red if: the throw ends the tick, or is swallowed with no log line]', async () => {
    H.flag = () => { throw new Error('flag-boom'); };
    const { job, log } = await loadJob();
    expect(await job.run()).toMatchObject({ targets: 2, polled: 2, failed: 0 });
    expect(log.error.mock.calls.map((c: unknown[]) => c[0])).toEqual(['import_poll.flag_lost_links']);
  });
});

describe('POLY-204 R4: the poll runs only the due targets, decided in the worker from the row\'s facts', () => {
  it('a target run 1 h ago on 6h opens nothing and is not ingested; the due one is  [red if: the poll ignores isDue and runs every row]', async () => {
    H.rows = [row(E1, C1, 1, { lastRunAt: new Date('2026-12-06T11:00:00Z') }), row(E2, C2, 2)];
    const { job } = await loadJob();
    const out = (await job.run()) as Record<string, unknown>;
    expect(H.ingestCalls.map((c) => c.target.connectionId)).toEqual([C2]);
    expect(H.bindings.filter((b) => b.connection_id === C1), 'no opener for a target that is not due').toEqual([]);
    expect(out.polled).toBe(1);
  });
  it('the same not-due target with a sync request is run  [red if: syncRequested is dropped on the way from the row]', async () => {
    H.rows = [row(E1, C1, 1, { lastRunAt: new Date('2026-12-06T11:00:00Z'), syncRequested: true })];
    const { job } = await loadJob();
    await job.run();
    expect(H.ingestCalls.map((c) => c.target.connectionId)).toEqual([C1]);
  });
  it('off with a pending first import is run; off without one is not  [red if: firstImportPending is dropped]', async () => {
    H.rows = [row(E1, C1, 1, { schedule: 'off', firstImportPending: true }), row(E2, C2, 2, { schedule: 'off' })];
    const { job } = await loadJob();
    await job.run();
    expect(H.ingestCalls.map((c) => c.target.connectionId)).toEqual([C1]);
  });
  it('the decision uses the clock at the run: at 17:59:59 a 6h target last run 12:00 is skipped, at 18:00 it runs  [red if: now is fixed at module load]', async () => {
    H.rows = [row(E1, C1, 1, { lastRunAt: new Date('2026-12-06T12:00:00Z') })];
    vi.setSystemTime(new Date('2026-12-06T17:59:59Z'));
    const { job } = await loadJob();
    await job.run();
    expect(H.ingestCalls).toEqual([]);
    vi.setSystemTime(new Date('2026-12-06T18:00:00Z'));
    await job.run();
    expect(H.ingestCalls.map((c) => c.target.connectionId)).toEqual([C1]);
  });
  it('the allowance is the provider\'s: a sync request 5 min after the last run of a fake connection (gap 600 s) is skipped  [red if: the allowance is not read from providerSyncAllowance]', async () => {
    H.rows = [row(E1, C1, 1, { lastRunAt: new Date('2026-12-06T11:55:00Z'), syncRequested: true })];
    const { job } = await loadJob();
    await job.run();
    expect(H.ingestCalls).toEqual([]);
  });
});

describe('SC6 (ruling §6): an attempt is counted even when its failure cannot be recorded', () => {
  it('ingest and recordFailedBatch both throw; importPoll at now and now + 60 s on one attempt log calls ingest once for that target  [red if: the attempt is not recorded before pollOne]', async () => {
    H.rows = [row(E1, C1, 1)]; // never run per the database, so only the attempt log can hold it back
    H.ingestImpl = async () => { throw new Error('provider down'); }; // recordFailedBatch is not in the mocked ingest module, so it throws too
    const { importPoll } = (await import('./import-poll.ts')) as any;
    const { createAttemptLog } = (await vi.importActual<any>('./import-attempts.ts'));
    const attempts = createAttemptLog();
    const log = logger();
    const t0 = new Date('2026-12-06T12:00:00Z');
    await importPoll(log, t0, attempts).catch(() => {});
    await importPoll(log, new Date(t0.getTime() + 60_000), attempts).catch(() => {});
    expect(H.ingestCalls.map((c) => c.target.connectionId)).toEqual([C1]);
    expect(attempts.latest(C1, 1)?.toISOString(), 'the attempt is in the log').toBe(t0.toISOString());
  });
  it('a fresh attempt log (a new worker) reads the database only: the same never-run target is polled  [red if: the log is shared beyond the instance passed]', async () => {
    H.rows = [row(E1, C1, 1)];
    const { importPoll } = (await import('./import-poll.ts')) as any;
    const { createAttemptLog } = (await vi.importActual<any>('./import-attempts.ts'));
    await importPoll(logger(), new Date('2026-12-06T12:00:00Z'), createAttemptLog());
    await importPoll(logger(), new Date('2026-12-06T12:01:00Z'), createAttemptLog());
    expect(H.ingestCalls).toHaveLength(2);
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
  it('a failure logs exactly { job, entity_id, connection_id, err, failure_code } (failure_rows null or absent) with err the thrown error itself, and no error_name or sqlstate key  [red if: the error is spread into fields the schema drops, or a message is passed]', async () => {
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
    // POLY-196 §3: the line gains failure_code and failure_rows; an error that is not an ImportFailure is recorded as internal and keeps err (SC9 drops err for an ImportFailure only).
    // failure_rows is null for every non-row code, so the line may carry it as null or leave it out.
    expect(Object.keys(fields).filter((k) => k !== 'failure_rows').sort(), 'exactly these keys').toEqual(['connection_id', 'entity_id', 'err', 'failure_code', 'job']);
    expect(fields.failure_rows ?? null).toBeNull();
    expect(fields).toMatchObject({ job: 'import_poll', entity_id: E1, connection_id: C1, failure_code: 'internal' });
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
