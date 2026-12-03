// POLY-143 ruling §2 (form A): the e2e client address. Plain node ESM, loaded only by a dynamic import from vite.config.ts when
// serve.ts set POLY_E2E_CLIENT_ADDRESS_HEADER=1 on `vite preview`. It lives under apps/web/tests, which .dockerignore keeps out of the image.
// A load counter, so a test can prove that `vite build` and `vite dev` never load this module (F12).
const counter = globalThis as { __polyE2eClientAddressLoads?: number };
counter.__polyE2eClientAddressLoads = (counter.__polyE2eClientAddressLoads ?? 0) + 1;

export const E2E_ADDRESS_HEADER = 'x-e2e-client-address';

const BASE = (198 << 24) | (18 << 16); // 198.18.0.0; the /15 runs to 198.19.255.255
const SPAN = 1 << 17;

/** The value iff it is one dotted-quad IPv4 string, no leading zeros, inside 198.18.0.0/15; else undefined. */
export function e2eClientAddress(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(value);
  if (!m) return undefined;
  const o = m.slice(1).map(Number);
  if (o.some((n) => n > 255)) return undefined;
  const n = ((o[0]! << 24) | (o[1]! << 16) | (o[2]! << 8) | o[3]!) - BASE;
  return n >= 0 && n < SPAN ? value : undefined;
}

/** 198.18.0.0 + workerIndex * 4096 + n. Throws outside the /15. */
export function addressFor(workerIndex: number, n: number): string {
  const off = workerIndex * 4096 + n;
  if (!Number.isInteger(off) || off < 0 || off >= SPAN) throw new Error(`address outside the 198.18.0.0/15 range: worker ${workerIndex}, test ${n}`);
  const v = BASE + off;
  return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.');
}

type Out = { setHeader(k: string, v: string): void; removeHeader(k: string): void };
type Incoming = { headers: Record<string, string | string[] | undefined>; socket: { remoteAddress?: string } };

/** The preview's '/api/auth' entry: same target as authProxy, but a valid e2e header becomes the client address. */
export function e2eAuthProxy(target: string) {
  return {
    target,
    changeOrigin: false,
    configure: (proxy: { on(ev: 'proxyReq', fn: (req: Out, incoming: Incoming) => void): void }) => {
      proxy.on('proxyReq', (req, incoming) => {
        const given = e2eClientAddress(incoming.headers[E2E_ADDRESS_HEADER]);
        req.setHeader('x-forwarded-for', given ?? (incoming.socket.remoteAddress ?? '').replace(/^::ffff:/, ''));
        req.removeHeader(E2E_ADDRESS_HEADER);
      });
    },
  };
}
