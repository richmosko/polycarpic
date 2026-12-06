// POLY-64c, RC10 (security-review.md, RC10a, RC10b, RC10f): web's CREDENTIAL_PUBLIC_KEY_FILE. A public value mounted as a file; web only.
// Pure unit tests: tmp files, no database. Helpers mirror loader.test.ts.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REGISTRY, SECRET_NAME_RE, checkConfig } from './index.ts';

type Svc = 'web' | 'auth' | 'worker' | 'migrate';
type Env = Record<string, string | undefined>;
const dir = mkdtempSync(join(tmpdir(), 'poly64-cfg-'));
let n = 0;
const file = (content: string): string => { const p = join(dir, `f${n++}`); writeFileSync(p, content); return p; };
const DBUSER: Record<Svc, string> = { web: 'poly_app', auth: 'poly_auth', worker: 'poly_worker', migrate: 'poly_migrator' };
const good = (svc: Svc, over: Env = {}): Env => {
  const e: Env = {
    APP_ENV: 'development', TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'http://localhost:5173',
    DATABASE_HOST: '127.0.0.1', DATABASE_PORT: '5432', DATABASE_NAME: 'polycarpic', DATABASE_USER: DBUSER[svc],
    DATABASE_SSLMODE: 'disable', DATABASE_PASSWORD_FILE: file('pw\n'),
  };
  if (svc === 'auth') e.AUTH_SECRET_FILE = file('auth-secret\n');
  return { ...e, ...over };
};
const vars = (svc: Svc, env: Env) => checkConfig(svc, env).map((p) => p.var);
const KEY_LINE = `k1 ${'A'.repeat(43)}\n`;
const V = 'CREDENTIAL_PUBLIC_KEY_FILE';

describe('RC10a: the registry row', () => {
  const row = REGISTRY.find((r) => r.var === V);
  it('exists, for web only, optional, a line, with the secret flag at its default  [red if: the row is missing, is wider than web, or is required]', () => {
    expect(row).toBeDefined();
    expect([...(row?.services ?? [])]).toEqual(['web']);
    expect(row?.required).toBe(false);
    expect(row?.shape).toBe('line');
    expect(row?.secret ?? true).toBe(true);
  });
  it('the name passes the secret-name pattern untouched (it ends in _FILE), and the keyring row keeps services []  [red if: SECRET_NAME_ALLOW is changed or the keyring is opened to a service]', () => {
    expect(SECRET_NAME_RE.test(V)).toBe(true);
    expect([...REGISTRY.find((r) => r.var === 'CREDENTIAL_KEYRING_FILE')!.services]).toEqual([]);
  });
});

describe('RC10f: where the file is accepted', () => {
  it('web: absent is fine, and a good one-line file is fine  [red if: web refuses it or requires it]', () => {
    expect(vars('web', good('web'))).not.toContain(V);
    expect(checkConfig('web', good('web', { [V]: file(KEY_LINE) }))).toEqual([]);
  });
  it('web: set but missing, or set but empty, or with two lines, is refused  [red if: the shape is not enforced]', () => {
    expect(vars('web', good('web', { [V]: join(dir, 'nope') }))).toContain(V);
    expect(vars('web', good('web', { [V]: file('') }))).toContain(V);
    expect(vars('web', good('web', { [V]: file(`${KEY_LINE}${KEY_LINE}`) }))).toContain(V);
  });
  // Each service is refused by name, with a good file, so only the services list can be the cause (the positive is web, above).
  it('worker, auth and migrate refuse the variable, even with a good file  [red if: the services list is wider]', () => {
    for (const svc of ['worker', 'auth', 'migrate'] as Svc[]) expect(vars(svc, good(svc, { [V]: file(KEY_LINE) })), svc).toContain(V);
  });
  it('operator refuses it too', () => {
    expect(vars('operator' as never, { ...good('worker'), DATABASE_USER: 'poly_operator', [V]: file(KEY_LINE) })).toContain(V);
  });
  it('the plain stem CREDENTIAL_PUBLIC_KEY is refused in staging and in production, as every registry stem is  [red if: the plain name is allowed]', () => {
    const rel = (svc: Svc, appEnv: string, over: Env = {}) => good(svc, { APP_ENV: appEnv, TLS_MODE: 'real-domain', PUBLIC_ORIGIN: 'https://app.example.com', PLAID_ENV: appEnv === 'production' ? 'production' : 'sandbox', DATABASE_SSLMODE: 'verify-full', ...over });
    for (const appEnv of ['staging', 'production']) {
      expect(vars('web', rel('web', appEnv)), `${appEnv}: positive control, nothing wrong with the base`).not.toContain('CREDENTIAL_PUBLIC_KEY');
      expect(vars('web', rel('web', appEnv, { CREDENTIAL_PUBLIC_KEY: KEY_LINE.trim() })), appEnv).toContain('CREDENTIAL_PUBLIC_KEY');
    }
  });
});
