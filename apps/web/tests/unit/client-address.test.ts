// POLY-143 ruling §2 (form A), F1, F2, F4, F5 at unit level: the e2e client-address seam in the Vite preview proxy.
// Contract (apps/web/tests/e2e/client-address.ts, plain node ESM, loaded by vite.config.ts only by a dynamic import, never by `vite build`):
//   export const E2E_ADDRESS_HEADER = 'x-e2e-client-address'
//   export function e2eClientAddress(value: unknown): string | undefined
//       the value iff it is ONE dotted-quad IPv4 string with no leading zeros inside 198.18.0.0/15 (198.18.0.0 to 198.19.255.255); else undefined
//   export function addressFor(workerIndex: number, n: number): string      198.18.0.0 + workerIndex * 4096 + n  (throws outside the /15)
//   export function e2eAuthProxy(target: string): the preview's '/api/auth' proxy entry; its `configure(proxy)` registers a 'proxyReq'
//       handler (outbound, incoming) that sets x-forwarded-for from the e2e header when it is valid, else from the socket address
//       (an ::ffff: prefix stripped, as authProxy does today), and ALWAYS removes the e2e header from the outbound request.
// Counter contract (F12): the module's top level does `globalThis.__polyE2eClientAddressLoads = ((globalThis as any).__polyE2eClientAddressLoads ?? 0) + 1`.
// vite.config.ts is the function form of defineConfig; it loads the module (a dynamic import) only for isPreview === true AND the variable exactly '1'.
// vite.config.ts: with env POLY_E2E_CLIENT_ADDRESS_HEADER=1 the preview's '/api/auth' entry is e2eAuthProxy; without it, today's authProxy
// (the e2e header is not read). `server.proxy` (vite dev) is today's authProxy in both cases.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'vite';
import { describe, expect, it } from 'vitest';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MOD = join(WEB, 'tests', 'e2e', 'client-address.ts');
const mod = async () => {
  if (!existsSync(MOD)) throw new Error('apps/web/tests/e2e/client-address.ts does not exist');
  return (await import(MOD)) as { E2E_ADDRESS_HEADER: string; e2eClientAddress(v: unknown): string | undefined; addressFor(w: number, n: number): string; e2eAuthProxy(t: string): { configure(p: unknown): void } };
};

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
    for (const v of ['198.18.0.5', '198.18.0.0', '198.19.255.255', '198.19.0.1', m.addressFor(0, 0), m.addressFor(1, 7), m.addressFor(3, 4095)]) expect(m.e2eClientAddress(v), v).toBe(v);
  });
  it('ignores 1.2.3.4, 127.0.0.2, 198.17.255.255, 198.20.0.0, two entries, a leading-zero form, a v6 form and non-strings  [red if: the range check is removed]', async () => {
    const m = await mod();
    for (const v of ['1.2.3.4', '127.0.0.2', '127.0.0.1', '198.17.255.255', '198.20.0.0', '198.18.0.1, 198.18.0.2', '198.18.0.1,1.2.3.4', '198.018.0.1', '198.18.00.1', '198.18.0', '198.18.0.256', ' 198.18.0.1', '198.18.0.1 ', '::ffff:198.18.0.1', '198.18.0.1:80', '', undefined, null, 5, ['198.18.0.1']]) expect(m.e2eClientAddress(v), String(v)).toBeUndefined();
  });
  it('addressFor is 198.18.0.0 + workerIndex*4096 + n and refuses a value outside the /15  [red if: two workers can get the same address]', async () => {
    const m = await mod();
    expect(m.addressFor(0, 0)).toBe('198.18.0.0');
    expect(m.addressFor(0, 255)).toBe('198.18.0.255');
    expect(m.addressFor(0, 256)).toBe('198.18.1.0');
    expect(m.addressFor(1, 0)).toBe('198.18.16.0');
    expect(new Set([m.addressFor(0, 4095), m.addressFor(1, 0)]).size).toBe(2);
    expect(() => m.addressFor(32, 0)).toThrow(/range|198\.18/i);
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

describe('F11 the variant\'s target is loopback and the same expression as authProxy\'s (seceng 4)', () => {
  it('e2eAuthProxy keeps the target it is given and has no host of its own  [red if: the host is built from a variable]', async () => {
    const m = await mod();
    const e = m.e2eAuthProxy('http://127.0.0.1:3456') as unknown as { target: string; changeOrigin?: boolean };
    expect(e.target).toBe('http://127.0.0.1:3456');
  });
  it('with the variable set the preview target is http://127.0.0.1:<AUTH_PUBLIC_PORT>, whatever other host-like variables say  [red if: a variable other than the port reaches the host]', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, { POLY_E2E_CLIENT_ADDRESS_HEADER: '1', AUTH_PUBLIC_PORT: '4567', AUTH_PUBLIC_HOST: 'evil.example', AUTH_HOST: 'evil.example', E2E_AUTH_HOST: 'evil.example' });
    try {
      const r = await loadConfigFromFile({ command: 'serve', mode: 'production', isPreview: true }, join(WEB, 'vite.config.ts'), WEB);
      const entry = r!.config.preview!.proxy!['/api/auth'] as { target: string };
      expect(entry.target).toBe('http://127.0.0.1:4567');
      expect((r!.config.server!.proxy!['/api/auth'] as { target: string }).target).toBe('http://127.0.0.1:4567');
    } finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
  });
});

describe('F5 vite.config.ts: the preview honours the header only when serve.ts set its variable', () => {
  async function previewConfigure(env: Record<string, string | undefined>): Promise<(p: unknown) => void> {
    const before = { ...process.env };
    Object.assign(process.env, env);
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k];
    try {
      const r = await loadConfigFromFile({ command: 'serve', mode: 'production', isPreview: true }, join(WEB, 'vite.config.ts'), WEB);
      return (r!.config.preview!.proxy!['/api/auth'] as { configure: (p: unknown) => void }).configure;
    } finally { for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k]; Object.assign(process.env, before); }
  }
  const incoming = { headers: { 'x-e2e-client-address': '198.18.0.9' }, socket: { remoteAddress: '127.0.0.1' } };
  it('with POLY_E2E_CLIENT_ADDRESS_HEADER=1 the header is honoured  [red if: the variable does not switch the seam on]', async () => {
    expect(pass(await previewConfigure({ POLY_E2E_CLIENT_ADDRESS_HEADER: '1' }), incoming).headers.get('x-forwarded-for')).toBe('198.18.0.9');
  });
  it('without the variable the header is ignored and the socket address is used  [red if: the seam is on by default]', async () => {
    expect(pass(await previewConfigure({ POLY_E2E_CLIENT_ADDRESS_HEADER: undefined }), incoming).headers.get('x-forwarded-for')).toBe('127.0.0.1');
  });
  it('any value but exactly "1" leaves it off (0, true, " 1", "1 ", yes, empty)  [red if: any truthy value turns it on]', async () => {
    for (const v of ['0', 'true', ' 1', '1 ', 'yes', '11', '']) expect(pass(await previewConfigure({ POLY_E2E_CLIENT_ADDRESS_HEADER: v }), incoming).headers.get('x-forwarded-for'), v).toBe('127.0.0.1');
  });
  it('vite dev (server.proxy) never honours it, with the variable set  [red if: the dev server shares the e2e variant]', async () => {
    const before = process.env.POLY_E2E_CLIENT_ADDRESS_HEADER;
    process.env.POLY_E2E_CLIENT_ADDRESS_HEADER = '1';
    try {
      const r = await loadConfigFromFile({ command: 'serve', mode: 'development', isPreview: false }, join(WEB, 'vite.config.ts'), WEB);
      const dev = (r!.config.server!.proxy!['/api/auth'] as { configure: (p: unknown) => void }).configure;
      expect(pass(dev, incoming).headers.get('x-forwarded-for')).toBe('127.0.0.1');
    } finally { if (before === undefined) delete process.env.POLY_E2E_CLIENT_ADDRESS_HEADER; else process.env.POLY_E2E_CLIENT_ADDRESS_HEADER = before; }
  });
});

// F12 (ruling item 2, architect): the module is loaded by preview and by nothing else. Red against a top-level import, which loads it
// for `vite build` and `vite dev` whenever the variable is set. Each case reads the counter before and after the config is loaded.
describe('F12 vite.config.ts loads the e2e module only for preview with the variable at exactly 1', () => {
  const KEY = '__polyE2eClientAddressLoads';
  const loadsOf = async (env: { command: 'build' | 'serve'; mode: string; isPreview: boolean }, variable: string | undefined) => {
    const before = process.env.POLY_E2E_CLIENT_ADDRESS_HEADER;
    if (variable === undefined) delete process.env.POLY_E2E_CLIENT_ADDRESS_HEADER; else process.env.POLY_E2E_CLIENT_ADDRESS_HEADER = variable;
    const g = globalThis as unknown as Record<string, number | undefined>;
    const n0 = g[KEY] ?? 0;
    try {
      const r = await loadConfigFromFile(env, join(WEB, 'vite.config.ts'), WEB);
      return { loaded: (g[KEY] ?? 0) - n0, config: r!.config };
    } finally { if (before === undefined) delete process.env.POLY_E2E_CLIENT_ADDRESS_HEADER; else process.env.POLY_E2E_CLIENT_ADDRESS_HEADER = before; }
  };
  const incoming = { headers: { 'x-e2e-client-address': '198.18.0.9' }, socket: { remoteAddress: '127.0.0.1' } };
  const plain = (c: Awaited<ReturnType<typeof loadsOf>>['config']) => pass((c.preview!.proxy!['/api/auth'] as { configure: (p: unknown) => void }).configure, incoming).headers.get('x-forwarded-for');
  it('vite build with the variable at 1: the module is not loaded and the preview entry is the plain proxy  [red if: a top-level import loads it]', async () => {
    const r = await loadsOf({ command: 'build', mode: 'production', isPreview: false }, '1');
    expect(r.loaded, 'module loads').toBe(0);
    expect(plain(r.config)).toBe('127.0.0.1');
  });
  it('vite dev with the variable at 1: the module is not loaded and the plain proxy is in place  [red if: a top-level import loads it]', async () => {
    const r = await loadsOf({ command: 'serve', mode: 'development', isPreview: false }, '1');
    expect(r.loaded, 'module loads').toBe(0);
    expect(plain(r.config)).toBe('127.0.0.1');
  });
  it('preview with the variable at 1: the module loads once and the variant is in place  [red if: preview does not load it]', async () => {
    const r = await loadsOf({ command: 'serve', mode: 'production', isPreview: true }, '1');
    expect(r.loaded, 'module loads').toBe(1);
    expect(plain(r.config)).toBe('198.18.0.9');
  });
  it('preview with any other value, or none: the module is not loaded  [red if: the variable is read loosely]', async () => {
    for (const v of [undefined, '0', 'true', ' 1', '']) {
      const r = await loadsOf({ command: 'serve', mode: 'production', isPreview: true }, v);
      expect(r.loaded, `value ${JSON.stringify(v)}`).toBe(0);
      expect(plain(r.config)).toBe('127.0.0.1');
    }
  });
});
