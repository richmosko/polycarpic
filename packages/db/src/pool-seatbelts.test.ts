// POLY-131 N3-5 (security): the app and worker pools refuse a configured user other than their own, as the auth and operator
// pools already do (AuthPoolRefused, OperatorPoolRefused). A seatbelt against our own code, not a boundary. No database:
// the refusal comes before any pool is built. Red on c7314bc7: appPool and workerPool build a pool for any user.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as pool from './pool.ts';
import { assertSchemaNotBehind, schemaStatus, SchemaBehindError } from './startup.ts';

let dir: string;
const env = (user: string) => ({
  DATABASE_HOST: '127.0.0.1',
  DATABASE_NAME: 'x',
  DATABASE_USER: user,
  DATABASE_PASSWORD_FILE: path.join(dir, 'pw'),
  DATABASE_SSLMODE: 'disable',
});
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-seatbelts-'));
  fs.writeFileSync(path.join(dir, 'pw'), 'not-a-real-password-file-content\n');
});
afterEach(async () => {
  await pool.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe.each([
  ['app', 'poly_app', 'AppPoolRefused', () => pool.appPool()],
  ['worker', 'poly_worker', 'WorkerPoolRefused', () => pool.workerPool()],
] as const)('the %s pool', (name, own, errName, get) => {
  it.each(['poly_worker', 'poly_app', 'poly_auth', 'poly_operator', 'poly_owner', 'poly_migrator', ''].filter((u) => u !== own))(
    'refuses DATABASE_USER=%s with the error class and message',
    (user) => {
      pool.configure({ [name]: env(user) });
      let caught: unknown;
      try {
        get();
      } catch (e) {
        caught = e;
      }
      expect(caught, 'it threw').toBeInstanceOf(Error);
      expect((caught as Error).name).toBe(errName);
      expect((caught as Error).message).toBe(`the ${name} pool requires DATABASE_USER=${own}`);
    },
  );
  it('refuses a missing user', () => {
    pool.configure({ [name]: { ...env(own), DATABASE_USER: undefined } });
    expect(() => get()).toThrow(new RegExp(`the ${name} pool requires DATABASE_USER=${own}`));
  });
  it('positive: its own user builds the pool, without connecting, and the pool is reused', () => {
    pool.configure({ [name]: env(own) });
    const p = get();
    expect(p).toBeDefined();
    expect(get()).toBe(p);
  });
});

// POLY-131 B4 (architect build review): a refused pool is a wrong start-up configuration, not an unreachable database. The guard
// rethrows the refusal as it is (name and message); the status read still never throws.
describe.each([
  ['app', 'poly_app', 'AppPoolRefused'],
  ['worker', 'poly_worker', 'WorkerPoolRefused'],
  ['auth', 'poly_auth', 'AuthPoolRefused'],
] as const)('start-up with a wrong user on the %s pool', (name, own, errName) => {
  it('assertSchemaNotBehind rethrows the refusal, with its name and message', async () => {
    pool.configure({ [name]: env('poly_owner') });
    const e = await assertSchemaNotBehind(name).then(() => undefined, (x: unknown) => x);
    expect(e, 'it threw').toBeInstanceOf(Error);
    expect((e as Error).name).toBe(errName);
    expect((e as Error).message).toBe(`the ${name} pool requires DATABASE_USER=${own}`);
    expect(e).not.toBeInstanceOf(SchemaBehindError);
  });
  it('schemaStatus still never throws: it reports unreachable', async () => {
    pool.configure({ [name]: env('poly_owner') });
    await expect(schemaStatus(name)).resolves.toMatchObject({ state: 'unreachable' });
  });
});
