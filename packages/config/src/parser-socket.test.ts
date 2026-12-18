// POLY-196 (ruling.md @ 954a64fd §5 @poly/config, §1 C9): PARSER_SOCKET is a plain (non-secret) variable, required for `worker` and `parser`
// in every APP_ENV; there is no in-process fallback. Titles end [red if: <wrong build>]. Red today: no PARSER_SOCKET row, no `parser` service.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REGISTRY, SERVICES, checkConfig } from './index.ts';

const dir = mkdtempSync(join(tmpdir(), 'poly196-cfg-'));
let k = 0;
const file = (c: string) => { const p = join(dir, `f${k++}`); writeFileSync(p, c); return p; };
type Env = Record<string, string | undefined>;
const ENVS = ['development', 'staging', 'production'] as const;
const worker = (appEnv: (typeof ENVS)[number], over: Env = {}): Env => ({
  APP_ENV: appEnv, TLS_MODE: 'real-domain', PUBLIC_ORIGIN: 'https://app.example.com',
  DATABASE_HOST: '127.0.0.1', DATABASE_PORT: '5432', DATABASE_NAME: 'polycarpic', DATABASE_USER: 'poly_worker', DATABASE_SSLMODE: 'disable', DATABASE_PASSWORD_FILE: file('pw\n'),
  ...(appEnv === 'development' ? {} : { PLAID_ENV: appEnv === 'staging' ? 'sandbox' : 'production' }),
  PARSER_SOCKET: '/run/parser/parser.sock',
  ...over,
});
const faults = (svc: string, env: Env) => checkConfig(svc as never, env).map((x: { var: string; fault: string }) => `${x.var}:${x.fault}`);

describe('the PARSER_SOCKET row', () => {
  it('is plain, required, for worker and parser only [red if: it is a *_FILE secret, optional, or given to web]', () => {
    const r = REGISTRY.find((x) => x.var === 'PARSER_SOCKET');
    expect(r).toBeDefined();
    expect(r!.secret).toBe(false);
    expect(r!.required).toBe(true);
    expect([...r!.services].sort()).toEqual(['parser', 'worker']);
  });
  it('`parser` is a service the registry knows', () => expect(SERVICES).toContain('parser'));
  it('no secret row names the parser service [red if: a secret is registered for the parser]', () => {
    expect(REGISTRY.filter((x) => x.secret !== false && (x.services as readonly string[]).includes('parser')).map((x) => x.var)).toEqual([]);
  });
});

describe('the worker refuses to start without it, in every APP_ENV (no in-process fallback)', () => {
  for (const appEnv of ENVS) {
    it(`${appEnv}: unset is PARSER_SOCKET:not_set, set is no PARSER_SOCKET fault [red if: development falls back to an in-process parser]`, () => {
      expect(faults('worker', worker(appEnv, { PARSER_SOCKET: undefined }))).toContain('PARSER_SOCKET:not_set');
      expect(faults('worker', worker(appEnv)).filter((f) => f.startsWith('PARSER_SOCKET'))).toEqual([]);
    });
  }
  it('web and auth have no PARSER_SOCKET requirement [red if: web is put on the socket (C9)]', () => {
    for (const svc of ['web', 'auth']) expect(checkConfig(svc as never, { APP_ENV: 'development' }).map((x: { var: string }) => x.var)).not.toContain('PARSER_SOCKET');
  });
});
