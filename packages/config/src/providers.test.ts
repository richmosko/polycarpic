// POLY-88 (ruling @ f353842c R9 and addendum A2 item 3; seceng O15, O16, T9). Provider configuration: four mounted files, `none` is off, a
// half-configured provider and a provider in private-CA mode refuse start, web holds the public client id and never a secret. Pure unit tests.
// Secrets are built at run time. Each refusal names its variable and fault, and has a positive twin. Titles end with [red if: <mutation>].
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FAULTS, REGISTRY, checkConfig, loadConfig } from './index.ts';

const dir = mkdtempSync(join(tmpdir(), 'poly88-cfg-'));
let n = 0;
const file = (c: string) => { const p = join(dir, `f${n++}`); writeFileSync(p, c); return p; };
const secretValue = ['qa', 'client', 'secret', Math.random().toString(36).slice(2), 'x'.repeat(10)].join('-');
const USER: Record<string, string> = { web: 'poly_app', auth: 'poly_auth', worker: 'poly_worker', migrate: 'poly_migrator', operator: 'poly_operator' };
type Svc = 'web' | 'auth' | 'worker';
type Env = Record<string, string | undefined>;
const base = (svc: Svc, appEnv: 'development' | 'staging' | 'production', over: Env = {}): Env => ({
  APP_ENV: appEnv, TLS_MODE: 'real-domain', PUBLIC_ORIGIN: 'https://app.example.com',
  DATABASE_HOST: '127.0.0.1', DATABASE_PORT: '5432', DATABASE_NAME: 'polycarpic', DATABASE_USER: USER[svc], DATABASE_SSLMODE: 'disable', DATABASE_PASSWORD_FILE: file('pw\n'),
  ...(appEnv === 'development' ? {} : { PLAID_ENV: appEnv === 'staging' ? 'sandbox' : 'production' }),
  ...(svc === 'auth' ? { AUTH_SECRET_FILE: file('s\n'), ...(appEnv === 'development' ? {} : { RESEND_API_KEY_FILE: file('k\n'), MAIL_FROM: 'noreply@example.com' }) } : {}),
  ...over,
});
const PRIVATE = { TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'https://polycarpic.local' };
const P = ['google', 'github'] as const;
const ID = (p: string) => `OAUTH_${p.toUpperCase()}_CLIENT_ID_FILE`;
const SECRET = (p: string) => `OAUTH_${p.toUpperCase()}_SECRET_FILE`;
const idValue = (p: string) => `qa-${p}-client.id_0001`;
/** The two (auth) or one (web) files of a provider, each holding a real value or `none`. */
const files = (svc: Svc, p: string, id: string, secret: string = secretValue): Env => ({ [ID(p)]: file(`${id}\n`), ...(svc === 'auth' ? { [SECRET(p)]: file(`${secret}\n`) } : {}) });
const allFiles = (svc: Svc, o: { google?: boolean; github?: boolean }): Env => P.reduce<Env>((acc, p) => ({ ...acc, ...files(svc, p, o[p] ? idValue(p) : 'none', o[p] ? secretValue : 'none') }), {});
const problems = (svc: Svc, env: Env) => checkConfig(svc, env).map((x) => `${x.var}:${x.fault}`);
const providers = (svc: Svc, env: Env): string[] => ((loadConfig(svc, env) as any).providers as (string | { id: string })[]).map((x) => (typeof x === 'string' ? x : x.id)).sort();
const ENVS = ['development', 'staging', 'production'] as const;

describe('R9 the registry rows', () => {
  for (const p of P) {
    it(`${ID(p)} is a one-line file for auth and web, optional  [red if: web cannot read the id, or another service can]`, () => {
      const r = REGISTRY.find((x) => x.var === ID(p))!;
      expect([[...(r?.services ?? [])].sort(), r?.shape, r?.required]).toEqual([['auth', 'web'], 'line', false]);
    });
    it(`${SECRET(p)} stays auth's alone  [red if: web may mount a client secret]`, () => {
      expect([...REGISTRY.find((x) => x.var === SECRET(p))!.services]).toEqual(['auth']);
      expect(problems('web', base('web', 'development', { [SECRET(p)]: file('x\n') }))).toContain(`${SECRET(p)}:forbidden`);
    });
  }
});

describe('R9 on, off', () => {
  for (const appEnv of ENVS) for (const svc of ['auth', 'web'] as const) {
    it(`${appEnv}, ${svc}: with no file and with every file \`none\`, no provider is on; both real turns exactly those on  [red if: \`none\` is read as a client id, or a provider is on by default]`, () => {
      expect(problems(svc, base(svc, appEnv))).toEqual([]);
      expect(providers(svc, base(svc, appEnv))).toEqual([]);
      expect(providers(svc, base(svc, appEnv, allFiles(svc, {})))).toEqual([]);
      expect(providers(svc, base(svc, appEnv, allFiles(svc, { google: true })))).toEqual(['google']);
      expect(providers(svc, base(svc, appEnv, allFiles(svc, { github: true })))).toEqual(['github']);
      expect(providers(svc, base(svc, appEnv, allFiles(svc, { google: true, github: true })))).toEqual(['github', 'google']);
    });
  }
});

describe('O15 half-configured refuses start in every APP_ENV', () => {
  it('the fault vocabulary has half_configured  [red if: the fault is missing from FAULTS, which the log schema reads]', () => expect([...FAULTS]).toContain('half_configured'));
  for (const appEnv of ENVS) for (const p of P) {
    for (const [label, env] of [
      ['a real id and a `none` secret', () => files('auth', p, idValue(p), 'none')],
      ['a `none` id and a real secret', () => files('auth', p, 'none', secretValue)],
      ['an id file with no secret file', () => ({ [ID(p)]: file(`${idValue(p)}\n`) })],
      ['a secret file with no id file', () => ({ [SECRET(p)]: file(`${secretValue}\n`) })],
    ] as const)
      it(`${appEnv}, ${p}: ${label} is half_configured and loadConfig throws  [red if: the provider is silently off, or on with half its settings]`, () => {
        const e = base('auth', appEnv, env());
        const got = checkConfig('auth', e);
        expect(got.filter((x) => x.fault === ('half_configured' as string)).length, JSON.stringify(got)).toBeGreaterThan(0);
        expect(got.every((x) => x.var.includes(p.toUpperCase())), JSON.stringify(got)).toBe(true);
        expect(JSON.stringify(got)).not.toContain(secretValue);
        expect(() => loadConfig('auth', e)).toThrow();
      });
  }
});

describe('R9 the client id has a shape', () => {
  for (const bad of ['short7c', 'has space-in-it', 'quote"in-the-id', `${'a'.repeat(201)}`, 'newline-then\nmore-lines'])
    it(`an id of ${JSON.stringify(bad.slice(0, 20))} (${bad.length}) is refused, naming the variable  [red if: any text becomes a client id]`, () => {
      for (const svc of ['auth', 'web'] as const) {
        const e = base(svc, 'production', files(svc, 'google', bad));
        expect(checkConfig(svc, e).map((x) => x.var)).toContain(ID('google'));
        expect(() => loadConfig(svc, e)).toThrow();
      }
    });
  it('8 and 200 characters of [A-Za-z0-9._-] pass  [red if: the bounds are off by one]', () => {
    for (const ok of ['abcd.1_-', 'a'.repeat(200)]) expect(problems('auth', base('auth', 'production', files('auth', 'google', ok)))).toEqual([]);
  });
});

describe('O15, A2 item 3: no provider in private-CA mode', () => {
  for (const svc of ['auth', 'web'] as const) for (const p of P)
    it(`${svc}: ${p} configured with TLS_MODE=private-ca refuses start; the same files in real-domain mode load, and \`none\` loads in private-CA mode  [red if: the home box offers a provider whose routes 404]`, () => {
      const on = base(svc, 'production', { ...PRIVATE, ...files(svc, p, idValue(p)) });
      expect(checkConfig(svc, on).length, 'private-ca with a provider').toBeGreaterThan(0);
      expect(checkConfig(svc, on).every((x) => x.var.includes(p.toUpperCase()) || x.var === 'TLS_MODE')).toBe(true);
      expect(() => loadConfig(svc, on)).toThrow();
      expect(problems(svc, base(svc, 'production', files(svc, p, idValue(p))))).toEqual([]);
      expect(providers(svc, base(svc, 'production', { ...PRIVATE, ...files(svc, p, 'none', 'none') }))).toEqual([]);
    });
});

describe('O16, T9: the plain names refuse start', () => {
  for (const name of ['GOOGLE_CLIENT_SECRET', 'GITHUB_CLIENT_SECRET', 'OAUTH_GOOGLE_SECRET', 'OAUTH_GITHUB_SECRET'])
    for (const appEnv of ENVS) for (const svc of ['auth', 'web'] as const)
      it(`${appEnv}, ${svc}: ${name} in the environment refuses start, naming it and not its value  [red if: a client secret can come from the environment]`, () => {
        const e = base(svc, appEnv, { [name]: secretValue });
        const got = checkConfig(svc, e);
        expect(got.map((x) => x.var)).toContain(name);
        expect(JSON.stringify(got)).not.toContain(secretValue);
        expect(() => loadConfig(svc, e)).toThrow();
        expect(problems(svc, base(svc, appEnv))).toEqual([]);
      });
});
