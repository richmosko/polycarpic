// POLY-88: the two REAL-DOMAIN stacks the provider specs run against. The main e2e stack is private-CA on localhost, where no provider may be
// configured (ruling R9), so these serve a public-looking name over HTTPS:
//   on    https://app.polycarpic-e2e.dev:<port+100>   both providers configured; Google and GitHub are the stand-ins inside the sign-in service
//   none  https://app.polycarpic-e2e.dev:<port+200>   the same stack's four files all `none`: a real domain with no provider
// A TLS proxy in this process (self-signed key made at run time, never committed) forwards to a `vite preview`, whose own /api/auth proxy
// reaches the stack's sign-in service. The browser maps the name to 127.0.0.1 (providers.spec.ts). One database and one sign-in service for
// `on`; `none` shares the database and needs no sign-in service of its own. Plain node ESM (the e2e server runs under node).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { cloneMigrated, dbEnv } from '../../../../tests/db/helpers/api.ts';
import { ensureBootstrapLockDir } from '../../../../tests/db/helpers/bootstrap-lock.ts';

export const PROVIDER_HOST = 'app.polycarpic-e2e.dev';
export const providerOrigins = (port: number) => ({ on: `https://${PROVIDER_HOST}:${port + 100}`, none: `https://${PROVIDER_HOST}:${port + 200}` });

type Tee = (child: ChildProcess, file: string) => ChildProcess;
export async function seedProviderStacks(o: { port: number; webDir: string; authEntry: string; outDir: string; server: unknown; tee: Tee }) {
  const dir = mkdtempSync(join(tmpdir(), 'poly88-e2e-'));
  const file = (name: string, value: string) => { const p = join(dir, name); writeFileSync(p, `${value}\n`, { mode: 0o600 }); return p; };
  const ssl = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${PROVIDER_HOST}`, '-keyout', join(dir, 'tls.key'), '-out', join(dir, 'tls.crt')]);
  if (ssl.status !== 0) throw new Error(`openssl failed: ${ssl.stderr}`);
  ensureBootstrapLockDir(); // serve.ts made it already; this keeps a caller of this module from cloning without it
  const db = cloneMigrated();
  const secret = ['e2e', 'auth', randomBytes(24).toString('hex')].join('-');
  const origins = providerOrigins(o.port);
  const authPort = o.port + 1100;
  const providerFiles = (svc: 'auth' | 'web', on: boolean) => {
    const env: Record<string, string> = {};
    for (const p of ['google', 'github']) {
      const up = p.toUpperCase();
      env[`OAUTH_${up}_CLIENT_ID_FILE`] = file(`${svc}-${p}-id-${on}`, on ? `e2e-${p}-client-id` : 'none');
      if (svc === 'auth') env[`OAUTH_${up}_SECRET_FILE`] = file(`${svc}-${p}-value-${on}`, on ? ['e2e', p, randomBytes(16).toString('hex')].join('-') : 'none');
    }
    return env;
  };
  const common = (origin: string) => ({ APP_ENV: 'development', TLS_MODE: 'real-domain', PUBLIC_ORIGIN: origin });
  // dbEnv writes its own password file each call
  const webEnv = (origin: string, on: boolean) => ({ ...process.env, ...dbEnv('poly_app', db), ...common(origin), ...providerFiles('web', on), AUTH_PUBLIC_PORT: String(authPort) });
  const inherited = { ...process.env };
  for (const k of Object.keys(inherited)) if (k.endsWith('_FILE')) delete inherited[k];
  const authEnv = { ...inherited, ...dbEnv('poly_auth', db), ...common(origins.on), ...providerFiles('auth', true), AUTH_SECRET_FILE: file('auth-key', secret), AUTH_PUBLIC_PORT: String(authPort) };
  const service = o.tee(spawn('node', [o.authEntry], { stdio: ['ignore', 'pipe', 'pipe'], env: authEnv }), 'providers-auth.log');
  for (let i = 0; ; i++) {
    // A provider service that does not start must not take the main stack's specs down with it: the provider specs fail, each naming this.
    if (i > 100 || service.exitCode !== null) {
      service.kill();
      writeFileSync(join(o.outDir, 'providers.json'), JSON.stringify({ error: 'the provider-stack sign-in service did not start (see tests/e2e/.auth/providers-auth.log)' }), { mode: 0o600 });
      return { startWeb() {}, stop() {} };
    }
    if (await fetch(`http://127.0.0.1:${authPort}/api/auth/ok`, { headers: { 'x-forwarded-for': '127.0.0.1' } }).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  writeFileSync(join(o.outDir, 'providers.json'), JSON.stringify({ db, server: o.server, secret, origins }), { mode: 0o600 });

  const tls = { key: readFileSync(join(dir, 'tls.key')), cert: readFileSync(join(dir, 'tls.crt')) };
  const proxy = (listen: number, target: number) => createServer(tls, (req, res) => {
    // vite preview listens on `localhost`, which is ::1 on macOS, so the name is dialled, not 127.0.0.1
    const up = request({ host: 'localhost', port: target, method: req.method, path: req.url, headers: { ...req.headers, host: `localhost:${target}` } }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
    up.on('error', () => { res.writeHead(502).end(); });
    req.pipe(up);
  }).listen(listen, '127.0.0.1');
  const proxies = [proxy(o.port + 100, o.port + 101), proxy(o.port + 200, o.port + 201)];
  const previews: ChildProcess[] = [];
  return {
    startWeb() {
      for (const [at, origin, on, log] of [[o.port + 101, origins.on, true, 'providers-web.log'], [o.port + 201, origins.none, false, 'noproviders-web.log']] as const)
        previews.push(o.tee(spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(at), '--strictPort'], { cwd: o.webDir, stdio: ['ignore', 'pipe', 'pipe'], env: webEnv(origin, on) }), log));
    },
    stop() {
      for (const c of [service, ...previews]) c.kill();
      for (const p of proxies) p.close();
    },
  };
}
