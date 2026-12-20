// POLY-143 ruling §2 (form A), F1, F2, F4, F5 at unit level: the e2e client-address seam in the Vite preview proxy.
// Contract (apps/web/tests/e2e/client-address.ts, plain node ESM, loaded by vite.config.ts only by a dynamic import, never by `vite build`):
//   export const E2E_ADDRESS_HEADER = 'x-e2e-client-address'
//   export function e2eClientAddress(value: unknown): string | undefined
//       the value iff it is ONE dotted-quad IPv4 string with no leading zeros inside 198.18.0.0/15 (198.18.0.0 to 198.19.255.255); else undefined
//   export const STRIDE = 1024; export function addressFor(workerIndex: number, n: number): string   198.18.0.0 + workerIndex * STRIDE + n
//       (throws when n >= STRIDE or the address is outside the /15)
//   export function e2eAuthProxy(target: string): the preview's '/api/auth' proxy entry; its `configure(proxy)` registers a 'proxyReq'
//       handler (outbound, incoming) that sets x-forwarded-for from the e2e header when it is valid, else from the socket address
//       (an ::ffff: prefix stripped, as authProxy does today), and ALWAYS removes the e2e header from the outbound request.
// apps/web/vite.config.ts is main's and names nothing e2e; the e2e preview uses apps/web/tests/e2e/vite.preview.config.ts (F11, F13).
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer, loadConfigFromFile } from 'vite';
import * as addr from '../e2e/client-address.ts'; // static: the poly/no-computed-import rule; the module exists since the seam landed
import { describe, expect, it } from 'vitest';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = async () => addr as unknown as { E2E_ADDRESS_HEADER: string; e2eClientAddress(v: unknown): string | undefined; addressFor(w: number, n: number): string; e2eAuthProxy(t: string): { configure(p: unknown): void } };

type Out = { headers: Map<string, string>; setHeader(k: string, v: string): void; removeHeader(k: string): void };
const outbound = (): Out => { const headers = new Map<string, string>(); return { headers, setHeader: (k, v) => void headers.set(k.toLowerCase(), v), removeHeader: (k) => void headers.delete(k.toLowerCase()) }; };
/** Runs the registered proxyReq handler the way http-proxy does: (outbound request, incoming request). */
function pass(configure: (p: unknown) => void, incoming: { headers: Record<string, string | string[]>; socket: { remoteAddress?: string } }, out = outbound()): Out {
  let h: ((o: Out, i: typeof incoming) => void) | undefined;
  configure({ on: (ev: string, fn: typeof h) => { if (ev === 'proxyReq') h = fn; } });
  if (!h) throw new Error('no proxyReq handler registered');
  for (const [k, v] of Object.entries(incoming.headers)) if (typeof v === 'string') out.headers.set(k, v); // the browser's own headers travel unless the handler changes them
  h(out, incoming);
  return out;
}

describe('F1 the validator: one dotted-quad IPv4 in 198.18.0.0/15', () => {
  it('accepts 198.18.0.5, 198.18.0.0, 198.19.255.255 and the addresses addressFor gives  [red if: the range check rejects the good ones]', async () => {
    const m = await mod();
    for (const v of ['198.18.0.5', '198.18.0.0', '198.19.255.255', '198.19.0.1', m.addressFor(0, 0), m.addressFor(1, 7), m.addressFor(3, 1023)]) expect(m.e2eClientAddress(v), v).toBe(v);
  });
  it('ignores 1.2.3.4, 127.0.0.2, 198.17.255.255, 198.20.0.0, two entries, a leading-zero form, a v6 form and non-strings  [red if: the range check is removed]', async () => {
    const m = await mod();
    for (const v of ['1.2.3.4', '127.0.0.2', '127.0.0.1', '198.17.255.255', '198.20.0.0', '198.18.0.1, 198.18.0.2', '198.18.0.1,1.2.3.4', '198.018.0.1', '198.18.00.1', '198.18.0', '198.18.0.256', ' 198.18.0.1', '198.18.0.1 ', '::ffff:198.18.0.1', '198.18.0.1:80', '', undefined, null, 5, ['198.18.0.1']]) expect(m.e2eClientAddress(v), String(v)).toBeUndefined();
  });
  it('addressFor is 198.18.0.0 + workerIndex*1024 + n and refuses a value outside the /15  [red if: two workers can get the same address]', async () => {
    const m = await mod();
    expect(m.addressFor(0, 0)).toBe('198.18.0.0');
    expect(m.addressFor(0, 255)).toBe('198.18.0.255');
    expect(m.addressFor(0, 256)).toBe('198.18.1.0');
    expect(m.addressFor(1, 0)).toBe('198.18.4.0');
    expect(new Set([m.addressFor(0, 1023), m.addressFor(1, 0)]).size).toBe(2);
    expect(() => m.addressFor(128, 0)).toThrow(/range|198\.18/i);
  });
  // POLY-187 row 42: the stride's edges. A worker restarts with a new index after each failure, so the index count is how many reds a run survives.
  it('the stride edge: 128 worker indexes, the last ends at 198.19.255.255, and test 1024 of a worker is refused  [red if: the stride grows back to 4096, or n spills into the next index]', async () => {
    const m = addr as unknown as { STRIDE: number; addressFor(w: number, n: number): string; e2eClientAddress(v: unknown): string | undefined };
    expect(m.STRIDE).toBe(1024);
    expect(m.addressFor(127, 1023)).toBe('198.19.255.255');
    expect(m.e2eClientAddress(m.addressFor(127, 1023))).toBe('198.19.255.255');
    expect(m.addressFor(0, 1023)).toBe('198.18.3.255');
    expect(() => m.addressFor(0, 1024)).toThrow(/beyond the worker's 1024 addresses/);
    expect(() => m.addressFor(126, 1024)).toThrow(/beyond the worker's 1024 addresses/);
    expect(() => m.addressFor(0, -1)).toThrow(/beyond the worker's/);
    expect(() => m.addressFor(128, 0)).toThrow(/outside the 198\.18\.0\.0\/15 range: worker 128/);
    const all = new Set<string>();
    for (let w = 0; w < 128; w++) for (const n of [0, 1023]) all.add(m.addressFor(w, n));
    expect(all.size, 'every index has its own first and last address').toBe(256);
  });
});

describe('F2 / F4 the proxy handler: the e2e address replaces the forwarded one, and the header never goes on', () => {
  const configure = async () => (await mod()).e2eAuthProxy('http://127.0.0.1:3000').configure as (p: unknown) => void;
  it('a valid header becomes x-forwarded-for even when the browser sent its own forged one, and the e2e header is removed  [red if: the browser value passes through or is appended, or the strip is removed]', async () => {
    const out = pass(await configure(), { headers: { 'x-forwarded-for': '9.9.9.9', 'x-e2e-client-address': '198.18.0.7' }, socket: { remoteAddress: '::ffff:127.0.0.1' } });
    expect(out.headers.get('x-forwarded-for')).toBe('198.18.0.7');
    expect(out.headers.has('x-e2e-client-address')).toBe(false);
  });
  it('an invalid value falls back to the socket address (the ::ffff: prefix stripped) and is still removed  [red if: a bad value is trusted or forwarded]', async () => {
    for (const v of ['1.2.3.4', '127.0.0.2', '198.18.0.1, 198.18.0.2', '198.018.0.1']) {
      const out = pass(await configure(), { headers: { 'x-forwarded-for': '9.9.9.9', 'x-e2e-client-address': v }, socket: { remoteAddress: '::ffff:127.0.0.1' } });
      expect(out.headers.get('x-forwarded-for'), v).toBe('127.0.0.1');
      expect(out.headers.has('x-e2e-client-address'), v).toBe(false);
    }
  });
  it('no header means the socket address, and a forged x-forwarded-for alone is still overwritten  [red if: the proxy stops overwriting the browser\'s value (POLY-149 R3)]', async () => {
    const out = pass(await configure(), { headers: { 'x-forwarded-for': '9.9.9.9' }, socket: { remoteAddress: '::1' } });
    expect(out.headers.get('x-forwarded-for')).toBe('::1');
  });
  it('a header sent twice (an array) is not honoured  [red if: the first of two values is taken]', async () => {
    const out = pass(await configure(), { headers: { 'x-e2e-client-address': ['198.18.0.1', '198.18.0.2'] }, socket: { remoteAddress: '127.0.0.1' } });
    expect(out.headers.get('x-forwarded-for')).toBe('127.0.0.1');
  });
});

// F11 (ruling item 2, re-ruled): apps/web/tests/e2e/vite.preview.config.ts = mergeConfig(base, { preview: { proxy: { '/api/auth': e2eAuthProxy(target) } } }).
// Both configs are loaded the way `vite preview` loads them. The e2e config may differ from the base in ONE place: preview.proxy['/api/auth'].
const BASE = join(WEB, 'vite.config.ts');
const E2E = join(WEB, 'tests', 'e2e', 'vite.preview.config.ts');
type Proxy = { target: string; configure: (p: unknown) => void };
type Cfg = { server?: { proxy?: Record<string, Proxy> }; preview?: Record<string, unknown> & { proxy?: Record<string, Proxy> }; plugins?: unknown[] } & Record<string, unknown>;
async function load(file: string): Promise<Cfg> {
  if (!existsSync(file)) throw new Error(`${file.slice(WEB.length + 1)} does not exist`);
  const r = await loadConfigFromFile({ command: 'serve', mode: 'production', isPreview: true }, file, WEB);
  if (!r) throw new Error(`${file} did not load`);
  return r.config as Cfg;
}
/** A comparable form: functions by their source, plugins by name (sveltekit() is a promise of an array, so each is awaited and flattened). */
async function norm(c: Cfg): Promise<unknown> {
  const plugins = (await Promise.all((c.plugins ?? []) as unknown[])).flat(Infinity).map((p) => (p as { name?: string } | false | null)).filter(Boolean).map((p) => (p as { name?: string }).name);
  const walk = (v: unknown): unknown => (typeof v === 'function' ? `fn:${v.toString()}` : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, walk(x)])) : v);
  return { ...(walk({ ...c, plugins: undefined }) as object), plugins };
}
const withPort = async <T>(port: string, fn: () => Promise<T>): Promise<T> => {
  const before = process.env.AUTH_PUBLIC_PORT;
  process.env.AUTH_PUBLIC_PORT = port;
  try { return await fn(); } finally { if (before === undefined) delete process.env.AUTH_PUBLIC_PORT; else process.env.AUTH_PUBLIC_PORT = before; }
};
const incomingE2e = { headers: { 'x-e2e-client-address': '198.18.0.9' }, socket: { remoteAddress: '127.0.0.1' } };

describe('F11 the e2e preview config is the base config with one preview entry replaced (seceng 4)', () => {
  it('the merged /api/auth preview target equals the base\'s, and follows AUTH_PUBLIC_PORT only  [red if: the e2e config builds its own target or host]', async () => {
    await withPort('4567', async () => {
      const [base, e2e] = [await load(BASE), await load(E2E)];
      expect(base.preview!.proxy!['/api/auth']!.target).toBe('http://127.0.0.1:4567');
      expect(e2e.preview!.proxy!['/api/auth']!.target).toBe(base.preview!.proxy!['/api/auth']!.target);
    });
  }, 60_000); // the first load of the two vite configs is billed here: 3.1 s on the CI runner (run 47647565023) against the default 5 s
  it('host-like variables do not reach the target  [red if: a variable other than the port builds the host]', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, { AUTH_PUBLIC_PORT: '4568', AUTH_PUBLIC_HOST: 'evil.example', AUTH_HOST: 'evil.example', E2E_AUTH_HOST: 'evil.example' });
    try { expect((await load(E2E)).preview!.proxy!['/api/auth']!.target).toBe('http://127.0.0.1:4568'); }
    finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
  });
  it('the merged entry\'s configure is the e2e one (it honours the header), the base\'s is not  [red if: the base entry survives the merge]', async () => {
    const [base, e2e] = [await load(BASE), await load(E2E)];
    expect(pass(e2e.preview!.proxy!['/api/auth']!.configure, incomingE2e).headers.get('x-forwarded-for')).toBe('198.18.0.9');
    expect(pass(base.preview!.proxy!['/api/auth']!.configure, incomingE2e).headers.get('x-forwarded-for')).toBe('127.0.0.1');
  });
  it('the merged dev proxy equals the base\'s, and the plugin count is unchanged and at least 5  [red if: the dev proxy or a plugin is replaced]', async () => {
    const [base, e2e] = [await load(BASE), await load(E2E)];
    expect(await norm({ server: e2e.server })).toEqual(await norm({ server: base.server }));
    const [bn, en] = [(await norm(base)) as { plugins: unknown[] }, (await norm(e2e)) as { plugins: unknown[] }];
    expect(en.plugins).toEqual(bn.plugins);
    expect(bn.plugins.length).toBeGreaterThanOrEqual(5);
  });
  it('the two resolved configs are equal in everything else: only preview.proxy[/api/auth] is removed before comparing  [red if: preview.host: true, a changed port, another proxy key or any other key is set in the e2e config]', async () => {
    const strip = async (c: Cfg) => {
      const n = (await norm(c)) as { preview?: { proxy?: Record<string, unknown> } };
      delete n.preview?.proxy?.['/api/auth'];
      return n;
    };
    const [base, e2e] = [await strip(await load(BASE)), await strip(await load(E2E))];
    expect(e2e).toEqual(base);
    expect((await load(E2E)).preview!.host, 'no preview.host beyond the base\'s').toBe((await load(BASE)).preview!.host);
  });
  it('the comparison can fail: a preview.host or an extra proxy key in a copy is not equal  [red if: the equality is vacuous]', async () => {
    const strip = async (c: Cfg) => { const n = (await norm(c)) as { preview?: { proxy?: Record<string, unknown> } }; delete n.preview?.proxy?.['/api/auth']; return n; };
    const base = await load(BASE);
    const wide: Cfg = { ...base, preview: { ...(base.preview ?? {}), host: true } };
    expect(await strip(wide)).not.toEqual(await strip(base));
    const more: Cfg = { ...base, preview: { ...(base.preview ?? {}), proxy: { ...base.preview!.proxy!, '/other': base.preview!.proxy!['/api/auth']! } } };
    expect(await strip(more)).not.toEqual(await strip(base));
  });
});

// F4 closed by a test that sends a real request: Vite's own proxy (the one `vite preview` uses) runs the real e2eAuthProxy entry in front of a stub upstream
// on an OS-assigned loopback port, and the stub records the headers it receives.
describe('F4 through a real proxy: the sign-in service receives no e2e header, and x-forwarded-for is the test address', () => {
  async function through(headers: Record<string, string>): Promise<Record<string, string | string[] | undefined>> {
    const seen: Record<string, string | string[] | undefined>[] = [];
    const upstream = createHttpServer((req, res) => { seen.push(req.headers); res.end('ok'); });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
    const target = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    // POLY-252: a Vite cache folder of its own per server, so parallel runs never clean the same node_modules/.vite at once.
    const cacheDir = mkdtempSync(join(tmpdir(), 'poly-vite-'));
    const vite = await createServer({ configFile: false, cacheDir, root: WEB, logLevel: 'silent', appType: 'custom', server: { port: 0, host: '127.0.0.1', proxy: { '/api/auth': addr.e2eAuthProxy(target) as never } } });
    try {
      await vite.listen();
      const port = (vite.httpServer!.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/auth/ok`, { headers });
      expect(res.status).toBe(200);
      expect(seen.length).toBe(1);
      return seen[0]!;
    } finally { await vite.close(); rmSync(cacheDir, { recursive: true, force: true }); await new Promise<void>((r) => upstream.close(() => r())); upstream.closeAllConnections(); }
  }
  it('a valid e2e address: the header is absent upstream and x-forwarded-for is that address, whatever the browser sent  [red if: the header is left in, or the browser\'s x-forwarded-for is kept or appended to]', async () => {
    const got = await through({ 'x-e2e-client-address': '198.18.0.9', 'x-forwarded-for': '1.2.3.4' });
    expect(got['x-e2e-client-address'], 'the e2e header never reaches the service').toBeUndefined();
    expect(got['x-forwarded-for']).toBe('198.18.0.9');
  });
  it('an invalid e2e address: the header is still absent and x-forwarded-for is the socket address  [red if: an invalid value is forwarded]', async () => {
    const got = await through({ 'x-e2e-client-address': '10.0.0.1', 'x-forwarded-for': '1.2.3.4' });
    expect(got['x-e2e-client-address']).toBeUndefined();
    expect(got['x-forwarded-for']).toBe('127.0.0.1');
  });
  it('no e2e header: the browser\'s forwarded value is overwritten by the socket address  [red if: the browser may set its own address]', async () => {
    expect((await through({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }))['x-forwarded-for']).toBe('127.0.0.1');
  });
});
