import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { bundlePackages } from './bundle-packages.ts';
import { CSP_DIRECTIVES } from './src/lib/csp.ts';

// The sign-in service owns /api/auth/* (POLY-152 R1.7): dev and preview proxy it; in production Caddy routes it.
// POLY-150 R8: the proxy plays Caddy: it sets the client address to the browser socket's and overwrites any x-forwarded-for the browser sent.
const authTarget = `http://127.0.0.1:${process.env.AUTH_PUBLIC_PORT ?? 3000}`;
const authProxy = {
  '/api/auth': {
    target: authTarget,
    changeOrigin: false,
    configure: (proxy: { on(ev: 'proxyReq', fn: (req: { setHeader(k: string, v: string): void }, incoming: { socket: { remoteAddress?: string } }) => void): void }) => {
      proxy.on('proxyReq', (req, incoming) => req.setHeader('x-forwarded-for', (incoming.socket.remoteAddress ?? '').replace(/^::ffff:/, '')));
    },
  },
};

// POLY-143: e2e only. serve.ts sets this on `vite preview`; the exact value "1" loads the test module that lets each test pick its own client address.
// The module lives under tests/ (never in the image) and is imported only when Vite runs preview with the variable at "1": never by `vite build` or `vite dev`.
const previewProxy = async (isPreview: boolean) =>
  isPreview && process.env.POLY_E2E_CLIENT_ADDRESS_HEADER === '1' ? { '/api/auth': (await import('./tests/e2e/client-address.ts')).e2eAuthProxy(authTarget) } : authProxy;

// Kit 3 takes its configuration here; there is no svelte.config.js.
// kit.csp is SECURITY C-07's home.
export default defineConfig(async ({ isPreview }) => ({
  server: { proxy: authProxy },
  preview: { proxy: await previewProxy(isPreview === true) },
  plugins: [
    tailwindcss(),
    bundlePackages(),
    sveltekit({
      // The adapter's own variables are not read by name: POLY_ADAPTER_* is refused at start (POLY-161 R1, R2).
      adapter: adapter({ envPrefix: 'POLY_ADAPTER_' }),
      csp: { mode: 'auto', directives: Object.fromEntries(Object.entries(CSP_DIRECTIVES).map(([k, v]) => [k, [...v]])) },
    }),
  ],
}));
