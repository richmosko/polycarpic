// POLY-152 R1.1, R1.2, seceng D2 and POLY-153 R9: the service's one listener (the internal /session listener is removed) and its startup checks, in process through
// `startAuthService(env)` (backend-lead-152's contract names, point 3). Red today: apps/auth does not exist. Titles end [red if: ...].
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated, dbEnv, freshDb } from './helpers/api';
import { freePort } from './helpers/free-port';
import net from 'node:net';

// the service's JSON log lines, collected (pino writes to the descriptor, not process.stdout.write); the real stream is kept so the output stays visible
const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = (await orig()) as any;
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); process.stdout.write(c); cb(); } }) }) };
});

// A TCP forwarder in front of Postgres with down()/up() on the same port (kept here: the auth area's test files may not import another area's helper).
async function startProxy(host: string, port: number) {
  const socks = new Set<net.Socket>();
  const make = () => net.createServer((c) => {
    const up = net.connect(port, host);
    for (const x of [c, up]) { socks.add(x); x.on('close', () => socks.delete(x)); x.on('error', () => x.destroy()); }
    c.pipe(up); up.pipe(c);
  });
  let server = make();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const own = (server.address() as net.AddressInfo).port;
  const down = async () => { for (const x of socks) x.destroy(); if (server.listening) await new Promise<void>((r) => server.close(() => r())); };
  return { port: own, kill: down, down, up: async () => { if (server.listening) return; server = make(); await new Promise<void>((r, j) => server.once('error', j).listen(own, '127.0.0.1', () => r())); } };
}

const SECRET = 'qa-auth-main-secret-0123456789abcdef0123456789abcdef';
const dir = mkdtempSync(join(tmpdir(), 'poly152-main-'));
const file = (n: string, c: string) => { const p = join(dir, n); writeFileSync(p, c); return p; };
let db: string;
type Svc = { publicOrigin: string; internalOrigin?: string; close(): Promise<void> };
// POLY-143 4c: the port is taken from the OS on the address the service binds (0.0.0.0), at start time; a start that loses the race to another
// process (EADDRINUSE) is retried once with a new port. `AUTH_PUBLIC_PORT: 'auto'` in an env means "pick one".
const AUTO = 'auto';
const withPort = async (env: Record<string, string>): Promise<Record<string, string>> => (env.AUTH_PUBLIC_PORT === AUTO ? { ...env, AUTH_PUBLIC_PORT: String(await freePort('0.0.0.0')) } : env);
const startOn = async (env: Record<string, string>): Promise<Svc> => {
  const { startAuthService } = (await import('../../apps/auth/src/main.ts')) as any;
  try { return await startAuthService(await withPort(env)); } catch (e) { if (!/EADDRINUSE/.test(String(e))) throw e; return startAuthService(await withPort(env)); }
};
const start = startOn;
const envFor = (database: string, over: Record<string, string> = {}): Record<string, string> => ({
  ...(process.env as Record<string, string>),
  APP_ENV: 'development', TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'https://app.qa.test',
  ...dbEnv('poly_auth', database), AUTH_SECRET_FILE: file('secret', `${SECRET}\n`),
  AUTH_PUBLIC_PORT: AUTO, // R9: no AUTH_INTERNAL_HOST / AUTH_INTERNAL_PORT
  ...over,
});
beforeAll(() => { db = cloneMigrated(); });

describe('R1.1 / R9 the one listener', () => {
  let svc: Svc;
  let startErr: unknown = null;
  const ready = (): Svc => { if (startErr) throw startErr; return svc; };
  const logs: string[] = [];
  const saved = { log: console.log, error: console.error, warn: console.warn };
  beforeAll(async () => {
    for (const k of ['log', 'error', 'warn'] as const) console[k] = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
    try { svc = await start(envFor(db)); } catch (x) { startErr = x; } finally { Object.assign(console, saved); }
  });
  afterAll(async () => { await svc?.close(); });

  it('the public listener answers /api/auth/ok 200 and nothing else: /, /session, /api/session, /api/authx, /healthz-less paths are 404 [red if: the public listener serves more than handleAuthRequest]', async () => {
    expect((await fetch(`${ready().publicOrigin}/api/auth/ok`, { headers: { 'x-forwarded-for': '127.0.0.1' } })).status).toBe(200); // R8: the client address is required in every APP_ENV, the proxy sets it
    for (const p of ['/', '/session', '/api/session', '/api/authx', '/sign-in', '/api/auth/../session'])
      expect((await fetch(`${ready().publicOrigin}${p}`, { redirect: 'manual' })).status, p).toBe(404);
  });
  it('R9: GET /session on the public listener is 404 for every spelling, with and without a cookie [red if: handleSessionRequest is still served]', async () => {
    for (const p of ['/session', '/api/session', '/api/auth/session-internal', '/session?x=1', '//session'])
      for (const cookie of [undefined, '__Secure-better-auth.session_token=abc.def'])
        expect((await fetch(`${ready().publicOrigin}${p}`, { redirect: 'manual', headers: cookie ? { cookie } : {} })).status, `${p} ${cookie ?? ''}`).toBe(404);
  });
  it('R9: the service exposes one origin; startAuthService returns no internalOrigin and the env cannot ask for one [red if: a second listener exists]', async () => {
    expect(ready().internalOrigin).toBeUndefined();
    const x = await (async () => { try { const s = await start(envFor(db, { AUTH_INTERNAL_HOST: '127.0.0.1', AUTH_INTERNAL_PORT: String(await freePort('0.0.0.0')) })); await s.close(); return null; } catch (e) { return e as Error; } })();
    expect(x, 'AUTH_INTERNAL_* is forbidden config for auth (R9)').not.toBeNull();
  });
  it('D2: the auth secret appears in no log line from startup or from a request [red if: the service logs its secret]', async () => {
    await fetch(`${ready().publicOrigin}/api/auth/ok`, { headers: { 'x-forwarded-for': '127.0.0.1' } });
    expect(logs.join('\n')).not.toContain(SECRET);
  });
});

describe('R1.2 startup checks: exit unless current_user is poly_auth, the secret reads, and migrations are at head', () => {
  const rejects = async (env: Record<string, string>) => { try { const s = await start(env); await s.close(); return null; } catch (x) { return x as Error; } };
  it('connected as poly_app (not poly_auth): refused [red if: current_user is not checked]', async () => {
    expect(await rejects(envFor(db, dbEnv('poly_app', db)))).not.toBeNull();
  });
  it('AUTH_SECRET_FILE unreadable: refused, and the message does not contain a secret [red if: the secret is not required]', async () => {
    const x = await rejects(envFor(db, { AUTH_SECRET_FILE: join(dir, 'does-not-exist') }));
    expect(x).not.toBeNull();
    expect(String(x?.message)).not.toContain(SECRET);
  });
  it('migrations not at head (a database no migration has run on): refused [red if: the head is not checked]', async () => {
    expect(await rejects(envFor(freshDb()))).not.toBeNull();
  });
  it('control: the same env against the migrated database starts [red if: the controls above are refused for another reason]', async () => {
    const s = await start(envFor(db));
    await s.close();
  });
});

// POLY-88 R9: the service passes the configured providers to authOptions, from the mounted files and from nothing else.
describe('POLY-88 R9: the providers the running service offers', () => {
  const ORIGIN = 'https://app.qa-providers.com';
  const providerEnv = (o: { google: [string, string]; github: [string, string] }, over: Record<string, string> = {}) => envFor(db, {
    TLS_MODE: 'real-domain', PUBLIC_ORIGIN: ORIGIN,
    OAUTH_GOOGLE_CLIENT_ID_FILE: file('gid', `${o.google[0]}\n`), OAUTH_GOOGLE_SECRET_FILE: file('gsec', `${o.google[1]}\n`),
    OAUTH_GITHUB_CLIENT_ID_FILE: file('hid', `${o.github[0]}\n`), OAUTH_GITHUB_SECRET_FILE: file('hsec', `${o.github[1]}\n`), ...over,
  });
  const VALUE = ['qa', 'main', 'provider', 'value'].join('-');
  let ip = 0;
  const social = (s: Svc, provider: string) => fetch(`${s.publicOrigin}/api/auth/sign-in/social`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': `203.0.113.${++ip}` }, body: JSON.stringify({ provider }) });

  it('both files real: /sign-in/social answers the provider\'s URL with the client id from the file; the other provider, both `none`, answers 404 Not found  [red if: main.ts passes no providers, or turns a `none` one on]', async () => {
    const s = await start(providerEnv({ google: ['qa-main-google-id', VALUE], github: ['none', 'none'] }));
    try {
      const on = await social(s, 'google');
      expect(on.status, await on.clone().text()).toBe(200);
      const u = new URL(((await on.json()) as { url: string }).url);
      expect([u.hostname, u.searchParams.get('client_id'), u.searchParams.get('redirect_uri')]).toEqual(['accounts.google.com', 'qa-main-google-id', `${ORIGIN}/api/auth/callback/google`]);
      const off = await social(s, 'github');
      expect([off.status, await off.json()]).toEqual([404, { message: 'Not found' }]);
    } finally { await s.close(); }
  });
  it('a half-configured provider, and a provider in private-CA mode, refuse start  [red if: the service starts with half a provider, or offers one on the home box]', async () => {
    const refused = async (env: Record<string, string>) => { try { const s = await start(env); await s.close(); return false; } catch { return true; } };
    expect(await refused(providerEnv({ google: ['qa-main-google-id', 'none'], github: ['none', 'none'] })), 'half').toBe(true);
    expect(await refused(providerEnv({ google: ['qa-main-google-id', VALUE], github: ['none', 'none'] }, { TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'https://app.qa.test' })), 'private-ca').toBe(true);
    expect(await refused(providerEnv({ google: ['none', 'none'], github: ['none', 'none'] }, { TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'https://app.qa.test' })), 'control: none in private-CA mode starts').toBe(false);
  });
});

// POLY-160 R5 (C23, C24): the database lost under a running auth service. A request that needs it answers an error and writes auth.request_failed; the service keeps running and the next
// request, once the database is back, works. [red if: survive() is removed from the auth pool: the process ends with an unhandled client error]
describe('the database lost under the auth service (POLY-160 R5)', () => {
  it('a request that needs the database fails with a logged auth.request_failed, then works again after the database returns', async () => {
    const base = dbEnv('poly_auth', db);
    const proxy = await startProxy(base.DATABASE_HOST!, Number(base.DATABASE_PORT));
    const lines = sunk.lines;
    lines.length = 0;
    let svc: Svc | undefined;
    try {
      svc = await start(envFor(db, { DATABASE_HOST: '127.0.0.1', DATABASE_PORT: String(proxy.port) }));
      const session = () => fetch(`${svc!.publicOrigin}/api/auth/sign-in/email`, { method: 'POST', headers: { 'x-forwarded-for': '127.0.0.1', 'content-type': 'application/json', origin: 'https://app.qa.test' }, body: JSON.stringify({ email: 'nobody@qa.test', password: 'qa-wrong-password-1' }) });
      const first = (await session()).status;
      expect(first, 'with the database up, an unknown account is a client error').toBeLessThan(500);
      await proxy.down();
      await new Promise((r) => setTimeout(r, 500));
      const down = await session();
      expect(down.status).toBeGreaterThanOrEqual(500);
      expect(lines.join('\n')).toContain('auth.request_failed');
      await proxy.up();
      let status = 999;
      for (let i = 0; i < 30 && status >= 500; i++) { status = (await session()).status; if (status >= 500) await new Promise((r) => setTimeout(r, 500)); }
      expect(status, 'the same request is a client error again').toBe(first);
      expect(lines.join('\n')).not.toContain('qa-poly_auth');
      // B6: the registration in main.ts: one warn line for the auth pool, carrying a type and a code only (no message, no detail, no client)
      const lost = lines.flatMap((l) => l.split('\n')).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).filter((j) => j.event === 'db.connection_lost.auth');
      expect(lost.length, 'the connection loss is reported for the auth pool').toBeGreaterThanOrEqual(1);
      for (const j of lost) {
        expect(j.level).toBe('warn');
        expect(Object.keys(j.err ?? {}).sort().every((k) => k === 'type' || k === 'code'), JSON.stringify(j.err)).toBe(true);
        expect(JSON.stringify(j)).not.toMatch(/password|detail|client|poly_auth/i);
      }
    } finally {
      await svc?.close();
      await proxy.kill().catch(() => undefined);
    }
  }, 60_000);
});
