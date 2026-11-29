// POLY-168 (ruling @ ecc85d89 R3.5; seceng P12, P22.4): a missing or bad common-password list stops the sign-in service before any pool
// or listener, and fails `auth check-config`. No database: @poly/db/startup is a recorder, so "no pool" is observed, not assumed. The built
// image is checked at the gate. Assumed: startAuthService(env, { commonPasswordsPath }) (development only), and
// checkCommonPasswordList(path?) -> 0 | 1 exported by packages/auth/src/common-password.ts or apps/auth/src/main.ts.
// Titles end [red if: ...].
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const startup = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('@poly/db/startup', () => ({
  onConnectionLost: () => {},
  configureAuthPool: () => { startup.calls.push('configureAuthPool'); },
  assertRole: async () => { startup.calls.push('assertRole'); throw new Error('stop-after-pool'); },
  assertSchemaNotBehind: async () => {},
  closePools: async () => {},
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const BUNDLED = join(HERE, '..', '..', '..', 'packages', 'auth', 'data', 'common-passwords.txt');
const dir = mkdtempSync(join(tmpdir(), 'poly168-start-'));
const put = (name: string, text: string) => { const p = join(dir, name); writeFileSync(p, text); return p; };
const good = () => readFileSync(BUNDLED, 'utf8');
const FAULTY: [string, () => string][] = [
  ['missing', () => join(dir, 'no-such-file.txt')],
  ['empty', () => put('empty.txt', '')],
  ['altered', () => put('altered.txt', good().replace('\nqwertyuiop\n', '\nqwertyuiox\n'))],
  ['short count', () => put('short.txt', `${good().trimEnd().split('\n').slice(0, -1).join('\n')}\n`)],
];

const envFor = (appEnv: string): Record<string, string> => {
  const pw = put('pw', 'p\n');
  return {
    APP_ENV: appEnv, TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'https://app.qa.test', AUTH_PUBLIC_PORT: '41998', PLAID_ENV: appEnv === 'production' ? 'production' : 'sandbox',
    DATABASE_HOST: 'localhost', DATABASE_NAME: 'x', DATABASE_USER: 'poly_auth', DATABASE_SSLMODE: 'disable', DATABASE_PASSWORD_FILE: pw,
    AUTH_SECRET_FILE: put('sec', 'seam-auth-secret-0123456789abcdef0123456789abcdef\n'), RESEND_API_KEY_FILE: put('rk', 're_key\n'), MAIL_FROM: 'no-reply@app.qa.test',
  };
};

let main: any;
let lib: any;
beforeAll(async () => {
  main = await import('./main.ts');
  lib = await import('../../../packages/auth/src/common-password.ts');
}, 120_000);
beforeEach(() => { startup.calls.length = 0; });
const startErr = (appEnv: string, deps?: unknown): Promise<any> => main.startAuthService(envFor(appEnv), deps).then(async (s: any) => { await s.close(); return null; }, (e: unknown) => e);

describe('P12: a bad list refuses start, before any pool or listener', () => {
  for (const [label, make] of FAULTY)
    it(`${label}: startAuthService rejects with CommonPasswordListError and configures no pool  [red if: the start-time load is removed, or runs after the pool]`, async () => {
      const x = await startErr('development', { commonPasswordsPath: make() });
      expect(x?.constructor?.name, String(x?.message)).toBe('CommonPasswordListError');
      expect(startup.calls).toEqual([]);
    });
  it('control: a good copy of the list gets as far as the pool  [red if: start fails earlier for another reason, so the four refusals prove nothing]', async () => {
    const x = await startErr('development', { commonPasswordsPath: put('copy.txt', good()) });
    expect(String(x?.message)).toBe('stop-after-pool');
    expect(startup.calls).toEqual(['configureAuthPool', 'assertRole']);
  });
  it('control: with no deps the bundled list loads and start gets as far as the pool', async () => {
    expect(String((await startErr('development'))?.message)).toBe('stop-after-pool');
  });
  for (const appEnv of ['staging', 'production'])
    it(`deps.commonPasswordsPath under APP_ENV=${appEnv} is a ConfigError before anything starts  [red if: a release image can be pointed at another list]`, async () => {
      const x = await startErr(appEnv, { commonPasswordsPath: put('copy.txt', good()) });
      expect(x?.constructor?.name, String(x?.message)).toBe('ConfigError');
      expect(JSON.stringify(x.problems)).toMatch(/deps/);
      expect(startup.calls).toEqual([]);
    });
});

describe('P12: auth check-config covers the list', () => {
  const check = (path?: string): { code: number; err: string } => {
    const fn = lib.checkCommonPasswordList ?? main.checkCommonPasswordList;
    expect(typeof fn, 'checkCommonPasswordList is exported').toBe('function');
    let err = '';
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(((c: unknown) => { err += String(c); return true; }) as never);
    try { return { code: fn(path), err }; } finally { spy.mockRestore(); }
  };
  for (const [label, make] of FAULTY)
    it(`${label}: exit code 1 and one check-config: line that quotes no entry  [red if: check-config passes a bad list, so the deployer rolls it out]`, () => {
      const r = check(make());
      expect(r.code).toBe(1);
      expect(r.err.trimEnd().split('\n')).toHaveLength(1);
      expect(r.err).toMatch(/^check-config: /);
      expect(r.err).not.toMatch(/qwertyuio|1234567890/);
    });
  it('control: a good copy and the bundled list are 0 and print nothing  [red if: check-config fails every list]', () => {
    expect(check(put('copy.txt', good()))).toEqual({ code: 0, err: '' });
    expect(check()).toEqual({ code: 0, err: '' });
  });
  it("the entry point's check-config runs both checks  [red if: the list check exists and the CLI never calls it]", () => {
    expect(readFileSync(join(HERE, 'main.ts'), 'utf8')).toMatch(/runCheckConfig\(\s*['"]auth['"]\s*\)\s*\|\|\s*checkCommonPasswordList\(\s*\)/);
  });
});

describe('P14: only the sign-in service loads the list', () => {
  it('web, worker and migrate source never names the list, its loader or the data file  [red if: another service loads or serves it]', async () => {
    const { readdirSync, statSync } = await import('node:fs');
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (['node_modules', 'build', '.svelte-kit', 'tests'].includes(n) ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
    const apps = join(HERE, '..', '..');
    const files = ['web', 'worker', 'migrate'].flatMap((a) => walk(join(apps, a, 'src'))).filter((f) => !/\.test\.ts$/.test(f));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/common-passwords\.txt|commonPasswordList|loadCommonPasswords/);
  });
});
