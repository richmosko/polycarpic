// POLY-194f: the worker's connection_revoke job (ruling.md e4b0cf99 §2, §7 T11; conditions @ 7cd4732c N19, N22, N23, N32). Unit: every collaborator is a stub that
// stands for a process or package boundary, as in import-poll.test.ts; tests/db/import-unlink-finish.test.ts runs the same job against a real database.
// ASSUMED seams, all from the ruling §2: buildJobs in ./index.ts returns { name: 'connection_revoke', everyMs: 60_000 }; the job reads
// readSchedule('connection_revoke') from @poly/db/schedule, builds a job_grant opener and a credential opener per target, runs
// withSystem('connection_revoke', target, grant, fn) inside the grant opener's callback, and fn calls revokeConnection(tx, credentialOpener, target)
// from packages/import/src/unlink.ts. A failing target logs 'connection_revoke.target' at error with entity_id, connection_id and err, and the run
// answers { targets, revoked, failed }. Titles end [red if: <wrong build>]. Red today: the job does not exist.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const H = vi.hoisted(() => ({
  rows: [] as any[],
  scheduleArgs: [] as unknown[][],
  bindings: [] as any[],
  inside: { depth: 0 },
  withSystemCalls: [] as { job: string; target: any; grant: Uint8Array; insideUse: boolean }[],
  revokeCalls: [] as { opener: any; target: any }[],
  revokeImpl: null as null | ((o: { opener: any; target: any }) => Promise<unknown>),
}));

vi.mock('../../../../packages/db/src/schedule.ts', () => ({ readSchedule: vi.fn(async (...a: unknown[]) => { H.scheduleArgs.push(a); return H.rows; }) }));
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
      return { kind: 'grant', use: async (_s: unknown, fn: (g: Uint8Array) => Promise<unknown>) => { const g = new Uint8Array(32).fill(1); H.inside.depth++; try { return await fn(g); } finally { H.inside.depth--; g.fill(0); } } };
    }
    return { kind: 'credential', use: vi.fn() };
  }),
}));
vi.mock('../../../../packages/import/src/unlink.ts', async (orig) => ({
  ...((await orig()) as object),
  revokeConnection: vi.fn(async (_tx: unknown, opener: any, target: any) => {
    H.revokeCalls.push({ opener, target });
    return H.revokeImpl ? H.revokeImpl({ opener, target }) : undefined;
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
  const job = buildJobs({ mailer: undefined, origin: 'https://app.qa.test', log }).find((j: any) => j.name === 'connection_revoke');
  return { job, log };
};

beforeAll(async () => { await import('./index.ts'); }, 60_000);
beforeEach(() => {
  H.rows = [row(E1, C1, 1), row(E2, C2, 2)];
  H.scheduleArgs.length = 0; H.bindings.length = 0; H.withSystemCalls.length = 0; H.revokeCalls.length = 0; H.revokeImpl = null; H.inside.depth = 0;
});
afterEach(() => { vi.useRealTimers(); });

describe('the job', () => {
  it('is registered as connection_revoke, every minute [red if: the job is missing from buildJobs or runs at another interval]', async () => {
    const { job } = await loadJob();
    expect(job).toBeDefined();
    expect(job.everyMs).toBe(60_000);
  });
  it('reads the schedule for connection_revoke, not import_poll [red if: the schedule read is hard-wired to the poll]', async () => {
    const { job } = await loadJob();
    await job.run();
    expect(H.scheduleArgs).toEqual([['connection_revoke']]);
  });
});

describe('per target: two openers, withSystem under the job name, the credential opener to the revoke', () => {
  it('a job_grant and a credential opener for each connection; withSystem(connection_revoke) inside the grant opener callback with the target; revokeConnection gets the credential opener [red if: the grant opener is passed on, or the job name is import_poll]', async () => {
    const { job } = await loadJob();
    const out = await job.run();
    for (const conn of [C1, C2]) expect(H.bindings.filter((b) => b.connection_id === conn).map((b) => b.purpose).sort()).toEqual(['credential', 'job_grant']);
    expect(H.withSystemCalls.map((c) => [c.job, c.target, c.insideUse])).toEqual([
      ['connection_revoke', { entityId: E1, connectionId: C1 }, true],
      ['connection_revoke', { entityId: E2, connectionId: C2 }, true],
    ]);
    expect(H.revokeCalls.map((c) => [c.opener.kind, c.target])).toEqual([['credential', { entityId: E1, connectionId: C1 }], ['credential', { entityId: E2, connectionId: C2 }]]);
    expect(out).toEqual({ targets: 2, revoked: 2, failed: 0 });
  });
  it('an empty schedule opens nothing and answers zeros [red if: a target-less pass runs]', async () => {
    H.rows = [];
    const { job } = await loadJob();
    expect(await job.run()).toEqual({ targets: 0, revoked: 0, failed: 0 });
    expect(H.bindings).toEqual([]);
    expect(H.withSystemCalls).toEqual([]);
  });
});

describe('T11 and N22, N23: a failing revoke is retried, never dropped', () => {
  it('a throwing revoke is logged as connection_revoke.target at error with entity_id, connection_id and err, the other target still runs, and the next run succeeds on the same target [red if: the failure stops the pass, is swallowed silently, or the target is not retried]', async () => {
    let calls = 0;
    H.revokeImpl = async ({ target }) => { if (target.connectionId === C1 && ++calls === 1) throw new Error('provider unreachable'); };
    const { job, log } = await loadJob();
    const first = await job.run();
    expect(calls, 'the fault fired').toBe(1);
    expect(first).toEqual({ targets: 2, revoked: 1, failed: 1 });
    expect(H.revokeCalls.map((c) => c.target.connectionId), 'the second target was still tried').toEqual([C1, C2]);
    expect(log.error).toHaveBeenCalledTimes(1);
    const [msg, fields] = log.error.mock.calls[0]!;
    expect(msg).toBe('connection_revoke.target');
    expect(fields).toMatchObject({ entity_id: E1, connection_id: C1 });
    expect(fields.err).toBeInstanceOf(Error);
    const second = await job.run();
    expect(second).toEqual({ targets: 2, revoked: 2, failed: 0 });
    expect(H.revokeCalls.filter((c) => c.target.connectionId === C1), 'revoke ran twice on the failed target').toHaveLength(2);
    expect(log.error).toHaveBeenCalledTimes(1);
  });
  it('the logs carry no grant bytes and no provider text beyond the error object [red if: a grant is logged]', async () => {
    H.revokeImpl = async () => { throw new Error('boom'); };
    const { job, log } = await loadJob();
    await job.run();
    const text = JSON.stringify([log.info.mock.calls, log.warn.mock.calls, log.debug.mock.calls, log.error.mock.calls.map(([m, f]: any) => [m, { entity_id: f.entity_id, connection_id: f.connection_id }])]);
    expect(text).not.toMatch(/grant|ciphertext|enc"|key_id/i);
  });
});
