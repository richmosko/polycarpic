// POLY-196 (ruling.md @ 954a64fd §3, §5 failure.ts, §7): every failure of a run is recorded with its code. pollOne passes an ImportFailure
// to recordFailedBatch as it is, and anything else as { code: 'internal', rows: null }; the log line carries failure_code and failure_rows,
// never a row value. ingest gets the socket transport for PARSER_SOCKET. Unit: the db, the opener and ingest are stubs (as import-poll.test.ts).
// Titles end [red if: <wrong build>]. Red today: failure.ts and parser-client.ts do not exist; ingest takes no transport.
// ASSUMED: @poly/import exports ImportFailure. The worker builds the transport with socketTransport(<PARSER_SOCKET from the environment>) per run or per target.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const H = vi.hoisted(() => ({
  rows: [] as any[],
  ingestArgs: [] as unknown[][],
  ingestImpl: null as null | (() => Promise<unknown>),
  failedCalls: [] as unknown[][],
  transports: [] as string[],
  attempts: null as null | { record: (...a: unknown[]) => void; latest: (...a: unknown[]) => Date | null },
}));

// A fresh attempt log per test, as import-poll.test.ts does: the module-level log would carry one test's attempt into the next.
vi.mock('./import-attempts.ts', async (orig) => ({
  ...((await orig()) as object),
  jobAttempts: { record: (...a: unknown[]) => H.attempts?.record(...a), latest: (...a: unknown[]) => H.attempts?.latest(...a) ?? null },
}));
vi.mock('../../../../packages/db/src/schedule.ts', () => ({ readSchedule: vi.fn(async () => H.rows), flagLostLinks: vi.fn(async () => 0) }));
vi.mock('../../../../packages/db/src/index.ts', async (orig) => ({
  ...((await orig()) as object),
  withSystem: vi.fn(async (_job: string, _target: unknown, _grant: Uint8Array, fn: (tx: unknown) => Promise<unknown>) => fn({ tx: 'stub' })),
}));
vi.mock('../../../../packages/secrets/src/open.ts', () => ({
  createOpener: vi.fn(async () => ({ use: async (_s: unknown, fn: (g: Uint8Array) => Promise<unknown>) => fn(new Uint8Array(32).fill(1)) })),
}));
vi.mock('../../../../packages/import/src/parser-client.ts', async (orig) => ({
  ...((await orig()) as object),
  socketTransport: vi.fn((path: string) => { H.transports.push(path); return { kind: 'socket', path, exchange: vi.fn() }; }),
}));
vi.mock('../../../../packages/import/src/ingest.ts', async (orig) => ({
  ...((await orig()) as object),
  ingest: vi.fn(async (...args: unknown[]) => { H.ingestArgs.push(args); return H.ingestImpl ? H.ingestImpl() : { batchId: 'b', inserted: 1, duplicate: 0 }; }),
  recordFailedBatch: vi.fn(async (...args: unknown[]) => { H.failedCalls.push(args); return 'failed-batch'; }),
}));

const E1 = '00000000-0000-4000-8000-0000000000e1';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const SEALED = { enc: new Uint8Array([1]), ciphertext: new Uint8Array([1, 1]), key_id: 'k1', alg_version: 1 as const };
const FACTS = { schedule: '6h', lastRunAt: null, allowanceRunAt: null, reserveRunAt: null, syncRequested: false, firstImportPending: false };
const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() });
const SOCK = '/run/parser/parser.sock';
let ImportFailure: any;

beforeAll(async () => {
  ({ ImportFailure } = await import('@poly/import'));
  await import('./index.ts');
}, 60_000);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-18T12:00:00Z'));
  vi.stubEnv('PARSER_SOCKET', SOCK);
  H.rows = [{ entityId: E1, connectionId: C1, provider: 'fake', grant: SEALED, ...FACTS }];
  H.ingestArgs.length = 0; H.failedCalls.length = 0; H.transports.length = 0; H.ingestImpl = null;
});
beforeEach(async () => { H.attempts = (await vi.importActual<any>('./import-attempts.ts')).createAttemptLog(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

async function runPoll(log = logger()) {
  const { importPoll } = (await import('./import-poll.ts')) as any;
  const fields = await importPoll(log, new Date('2026-12-18T12:00:00Z'));
  return { log, fields };
}

describe('the transport', () => {
  it('ingest gets the socket transport for PARSER_SOCKET as its third argument [red if: ingest is called without a transport, or with an in-process one]', async () => {
    await runPoll();
    expect(H.transports).toContain(SOCK);
    expect(H.ingestArgs).toHaveLength(1);
    expect(H.ingestArgs[0]![2]).toMatchObject({ kind: 'socket', path: SOCK });
    expect(H.ingestArgs[0]![3]).toEqual({ entityId: E1, connectionId: C1 });
  });
});

describe('the failure record (§3, §7)', () => {
  it('an ImportFailure reaches recordFailedBatch with its code and row count [red if: the code is dropped or replaced by internal]', async () => {
    H.ingestImpl = async () => { throw new ImportFailure('row_field', 3); };
    const { fields } = await runPoll();
    expect(H.failedCalls).toHaveLength(1);
    const failure = H.failedCalls[0]![3] as { code: string; rows: number | null };
    expect({ code: failure.code, rows: failure.rows }).toEqual({ code: 'row_field', rows: 3 });
    expect(fields).toMatchObject({ targets: 1, polled: 0, failed: 1 });
  });
  it('a row_duplicate carries its count', async () => {
    H.ingestImpl = async () => { throw new ImportFailure('row_duplicate', 2, { index: 1, field: 'providerTxnId' }); };
    await runPoll();
    expect(H.failedCalls[0]![3]).toMatchObject({ code: 'row_duplicate', rows: 2 });
  });
  for (const code of ['parser_unavailable', 'parser_timeout', 'parser_crashed', 'parse_failed', 'input_too_large', 'answer_too_large', 'too_many_rows', 'answer_invalid', 'run_timeout']) {
    it(`${code} is recorded as ${code} with no row count [red if: the mapping loses the code]`, async () => {
      H.ingestImpl = async () => { throw new ImportFailure(code, null); };
      await runPoll();
      expect(H.failedCalls[0]![3]).toMatchObject({ code, rows: null });
    });
  }
  it('any other error is recorded as internal, rows null [red if: a plain Error records nothing, or its message becomes the code]', async () => {
    H.ingestImpl = async () => { throw new Error('boom: payee Corner Cafe'); };
    await runPoll();
    expect(H.failedCalls[0]![3]).toEqual({ code: 'internal', rows: null });
  });
  it('a failed run still records the attempt before the call, so the next tick does not retry at once (L5, POLY-204 SC6) [red if: a failure frees the gap]', async () => {
    H.ingestImpl = async () => { throw new ImportFailure('parser_timeout', null); };
    await runPoll();
    H.ingestArgs.length = 0;
    await runPoll();
    expect(H.ingestArgs, 'the second tick, one minute later at most, runs nothing').toHaveLength(0);
  });
});

describe('the log line', () => {
  it('import_poll.target carries failure_code and failure_rows, and no row value [red if: the code is missing, or payee text is logged]', async () => {
    H.ingestImpl = async () => { throw new ImportFailure('row_account', 2, { index: 4, field: 'providerAccountRef' }); };
    const { log } = await runPoll();
    const call = log.error.mock.calls.find((c: unknown[]) => c[0] === 'import_poll.target');
    expect(call).toBeDefined();
    expect(call![1]).toMatchObject({ job: 'import_poll', entity_id: E1, connection_id: C1, failure_code: 'row_account', failure_rows: 2, index: 4, field: 'providerAccountRef' });
  });
  it('an ImportFailure is logged without its err.message (SC9) [red if: err.message is logged for an ImportFailure]', async () => {
    const e = new ImportFailure('answer_invalid');
    (e as any).message = 'QA196MARKER';
    H.ingestImpl = async () => { throw e; };
    const { log } = await runPoll();
    expect(JSON.stringify(log.error.mock.calls, (_k, v) => (v instanceof Error ? { ...v, message: v.message } : v))).not.toContain('QA196MARKER');
  });
});
