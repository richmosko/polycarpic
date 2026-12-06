// POLY-131 L-2 (lead decision, 2026-12-03; seceng L2-1 to L2-4; architect section 3): when ROLLBACK itself fails, at both pooled
// sites (inTransaction in context.ts, schemaStatus in startup.ts) the backend is destroyed, not returned to the pool, and both
// errors are reported to whoever can act on them:
//   - the caller gets the ORIGINAL error object, by identity, never wrapped, never replaced;
//   - client.release gets the raw ROLLBACK error (pg then destroys the client);
//   - the lost-connection channel is told once: pool name, error type and SQLSTATE, nothing else;
//   - NOTHING is added to the original: no `cause`, no named property, no sanitised summary (lead's final form, 2026-12-03). A
//     logger or respond.ts path that serialises the original must never carry the pg error (its `client` holds the connection
//     settings, its `detail` quotes row values).
// No database: the pool's connect() is replaced by a fake client whose ROLLBACK rejects. Red on c7314bc7: release gets a made-up
// Error('rollback failed'), nothing is reported, startup.ts releases with no argument.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import util from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import journal from '../migrations/meta/_journal.json' with { type: 'json' };
import { withAuthSession, withContextFreeTx, withOperatorTx, withSession, withSignInTx, withSystem } from './context.ts';
import * as pool from './pool.ts';
import { schemaStatus } from './startup.ts';

const CANARY_PW = 'canary-password-word';
const CANARY_DETAIL = 'canary-detail-word';
const CANARY_MSG = 'canary-message-word';

let dir: string;
const env = (user: string) => ({
  DATABASE_HOST: '127.0.0.1',
  DATABASE_NAME: 'x',
  DATABASE_USER: user,
  DATABASE_PASSWORD_FILE: path.join(dir, 'pw'),
  DATABASE_SSLMODE: 'disable',
});
const rollbackError = () => Object.assign(new Error(CANARY_MSG), { code: '57P01', detail: CANARY_DETAIL, client: { password: CANARY_PW } });

interface Fake {
  client: pg.PoolClient;
  release: ReturnType<typeof vi.fn>;
  seen: string[];
}
function fakeClient(opts: { rollback: 'ok' | Error }): Fake {
  const seen: string[] = [];
  const release = vi.fn();
  const query = vi.fn(async (q: unknown) => {
    const text = typeof q === 'string' ? q : (q as { text: string }).text;
    seen.push(text);
    if (text === 'ROLLBACK' && opts.rollback !== 'ok') throw opts.rollback;
    if (/current_user_id\(\) IS NULL/.test(text)) return { rows: [{ ok: true }], command: 'SELECT' };
    if (/to_regclass/.test(text)) return { rows: [{ ok: true }], command: 'SELECT' };
    if (/created_at FROM drizzle/.test(text)) return { rows: journal.entries.map((e) => ({ created_at: e.when })), command: 'SELECT' };
    return { rows: [], command: text.split(' ')[0] };
  });
  return { client: { query, release, on: vi.fn(), once: vi.fn(), removeListener: vi.fn() } as unknown as pg.PoolClient, release, seen };
}

let lost: unknown[];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rollback-failure-'));
  fs.writeFileSync(path.join(dir, 'pw'), CANARY_PW + '\n');
  pool.configure({ app: env('poly_app'), auth: env('poly_auth'), worker: env('poly_worker'), operator: env('poly_operator') });
  lost = [];
  pool.onConnectionLost((e) => lost.push(e));
});
afterEach(async () => {
  pool.onConnectionLost(() => undefined);
  vi.restoreAllMocks();
  await pool.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const plant = (p: pg.Pool, f: Fake) => vi.spyOn(p, 'connect').mockResolvedValue(f.client as never);

describe('inTransaction (context.ts): the fn throws and ROLLBACK fails', () => {
  async function run(thrown: unknown, rb: Error) {
    const f = fakeClient({ rollback: rb });
    plant(pool.authPool(), f);
    let caught: unknown = Symbol('nothing');
    try {
      await withContextFreeTx(async () => {
        throw thrown;
      });
    } catch (e) {
      caught = e;
    }
    return { f, caught };
  }

  it('the caller gets the original error object, by identity, with class, name and code untouched', async () => {
    class Domain extends Error {
      code = 'P0002';
      constructor() {
        super('no such thing');
        this.name = 'Domain';
      }
    }
    const original = new Domain();
    const { caught } = await run(original, rollbackError());
    expect(caught).toBe(original);
    expect(caught).toBeInstanceOf(Domain);
    expect((caught as Domain).name).toBe('Domain');
    expect((caught as Domain).code).toBe('P0002');
  });

  it('release is called once, with the raw ROLLBACK error by identity', async () => {
    const rb = rollbackError();
    const { f } = await run(new Error('first'), rb);
    expect(f.release).toHaveBeenCalledTimes(1);
    expect(f.release.mock.calls[0]).toHaveLength(1);
    expect(f.release.mock.calls[0]![0]).toBe(rb);
  });

  it('the lost-connection channel is told once: pool, type and SQLSTATE only', async () => {
    await run(new Error('first'), rollbackError());
    expect(lost).toEqual([{ pool: 'auth', type: 'Error', code: '57P01' }]);
    expect(JSON.stringify(lost)).not.toContain(CANARY_MSG);
    expect(JSON.stringify(lost)).not.toContain(CANARY_PW);
    expect(JSON.stringify(lost)).not.toContain(CANARY_DETAIL);
  });

  it('the original gains no property of any kind: same own names, same values, no cause', async () => {
    const original = new Error('first');
    const before = Object.fromEntries(Object.getOwnPropertyNames(original).map((k) => [k, (original as unknown as Record<string, unknown>)[k]]));
    await run(original, rollbackError());
    expect(Object.getOwnPropertyNames(original).sort()).toEqual(Object.keys(before).sort());
    for (const k of Object.keys(before)) expect((original as unknown as Record<string, unknown>)[k]).toBe(before[k]);
    expect('cause' in original).toBe(false);
    expect(Object.getOwnPropertySymbols(original)).toEqual([]);
  });

  it('nothing the caller can serialise carries the pg error: no property holds it, no text of it leaks', async () => {
    const original = new Error('first');
    const rb = rollbackError();
    await run(original, rb);
    const props = Object.getOwnPropertyNames(original).map((k) => (original as unknown as Record<string, unknown>)[k]);
    for (const v of props) {
      expect(v).not.toBe(rb);
      if (v !== null && typeof v === 'object') for (const v2 of Object.values(v as object)) expect(v2).not.toBe(rb);
    }
    const everything = util.inspect(original, { depth: 6, showHidden: true }) + JSON.stringify(original, Object.getOwnPropertyNames(original));
    for (const c of [CANARY_PW, CANARY_DETAIL, CANARY_MSG]) expect(everything).not.toContain(c);
  });

  it('an existing cause is left as it was', async () => {
    const cause = new Error('earlier');
    const original = new Error('first', { cause });
    await run(original, rollbackError());
    expect(original.cause).toBe(cause);
  });

  it('a frozen original is still thrown by identity', async () => {
    const original = Object.freeze(new Error('first'));
    const { caught } = await run(original, rollbackError());
    expect(caught).toBe(original);
  });

  it('a thrown primitive is still thrown as it was', async () => {
    const { caught, f } = await run('plain string', rollbackError());
    expect(caught).toBe('plain string');
    expect(f.release.mock.calls[0]![0]).toBeInstanceOf(Error);
  });

  it('a ROLLBACK error with no usable name or code is reported as unknown and no code', async () => {
    const rb = Object.assign(new Error(CANARY_MSG), { name: 'has a space ' + CANARY_DETAIL, code: 'bad code ' + CANARY_PW });
    const original = new Error('first');
    await run(original, rb);
    expect(lost).toEqual([{ pool: 'auth', type: 'unknown', code: undefined }]);
    expect(Object.getOwnPropertyNames(original).sort()).toEqual(['message', 'stack']);
  });
});

describe('inTransaction positive: ROLLBACK succeeds', () => {
  it('release is called with no argument, nothing is reported, and the original is untouched', async () => {
    const f = fakeClient({ rollback: 'ok' });
    plant(pool.authPool(), f);
    const original = new Error('first');
    await expect(
      withContextFreeTx(async () => {
        throw original;
      }),
    ).rejects.toBe(original);
    expect(f.release).toHaveBeenCalledTimes(1);
    expect(f.release.mock.calls[0]?.[0]).toBeUndefined();
    expect(lost).toEqual([]);
    expect(Object.getOwnPropertyNames(original).sort()).toEqual(['message', 'stack']);
  });
  it('a transaction that commits releases with no argument and returns its value', async () => {
    const f = fakeClient({ rollback: 'ok' });
    plant(pool.authPool(), f);
    await expect(withContextFreeTx(async () => 42)).resolves.toBe(42);
    expect(f.release.mock.calls[0]?.[0]).toBeUndefined();
    expect(f.seen).not.toContain('ROLLBACK');
  });
});

describe('schemaStatus (startup.ts): ROLLBACK fails after a check', () => {
  it('releases the client with the raw ROLLBACK error by identity, once, and reports it once (type and code only)', async () => {
    const rb = rollbackError();
    const f = fakeClient({ rollback: rb });
    plant(pool.appPool(), f);
    const s = await schemaStatus('app');
    expect(['current', 'unreachable']).toContain(s.state);
    expect(f.release).toHaveBeenCalledTimes(1);
    expect(f.release.mock.calls[0]).toHaveLength(1);
    expect(f.release.mock.calls[0]![0]).toBe(rb);
    expect(lost).toEqual([{ pool: 'app', type: 'Error', code: '57P01' }]);
    expect(JSON.stringify(s) + JSON.stringify(lost)).not.toMatch(new RegExp(`${CANARY_PW}|${CANARY_DETAIL}|${CANARY_MSG}`));
  });
  it('positive: with a working ROLLBACK the status is current and release has no argument', async () => {
    const f = fakeClient({ rollback: 'ok' });
    plant(pool.appPool(), f);
    const s = await schemaStatus('app');
    expect(s.state).toBe('current');
    expect(f.release).toHaveBeenCalledTimes(1);
    expect(f.release.mock.calls[0]?.[0]).toBeUndefined();
    expect(lost).toEqual([]);
  });
});

// POLY-131 B2 (architect build review): the label the lost-connection channel gets is the pool the wrapper really used, for every
// wrapper kind, with no fallback to 'app'. The wrapper's own setup may throw on the fake client's empty rows; that is still a failed
// transaction whose ROLLBACK then fails, which is the path under test.
const boom = async (): Promise<never> => {
  throw new Error('fn failed');
};
describe.each([
  ['withSession', 'app', () => pool.appPool(), () => withSession('h', boom)],
  ['withAuthSession', 'auth', () => pool.authPool(), () => withAuthSession('t', boom)],
  ['withSignInTx', 'auth', () => pool.authPool(), () => withSignInTx(boom)],
  ['withContextFreeTx', 'auth', () => pool.authPool(), () => withContextFreeTx(boom)],
  ['withSystem', 'worker', () => pool.workerPool(), () => withSystem('job', { entityId: 'e' }, new Uint8Array(32), boom)],
  ['withOperatorTx', 'operator', () => pool.operatorPool(), () => withOperatorTx(boom)],
] as const)('the channel label for %s', (_kind, label, getPool, call) => {
  it(`is ${label}, once, and release gets the raw ROLLBACK error`, async () => {
    const rb = rollbackError();
    const f = fakeClient({ rollback: rb });
    plant(getPool(), f);
    await call().catch(() => undefined);
    expect(lost).toEqual([{ pool: label, type: 'Error', code: '57P01' }]);
    expect(f.release).toHaveBeenCalledTimes(1);
    expect(f.release.mock.calls[0]![0]).toBe(rb);
  });
});
