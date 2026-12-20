// POLY-178 criterion 5 (ruling R5 with Addenda 1 and 2; strings: DESIGN design-system-spec.md § Page status): the in-shell error page, rendered on
// the server with $app/state stubbed. The words depend on the status band and on being signed in, nothing else. Titles end [red if: <mutation>].
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// POLY-252: a Vite cache folder of its own, so two runs (or two files) never clean the same node_modules/.vite at once (ENOTEMPTY).
const cacheDir = mkdtempSync(join(tmpdir(), 'poly-vite-'));
let vite: ViteDevServer;
let ErrorPage: Component;
const g = globalThis as unknown as { __page: Record<string, unknown> };

beforeAll(async () => {
  vite = await createServer({
    configFile: false,
    cacheDir,
    root: fileURLToPath(new URL('..', import.meta.url)),
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false },
    oxc: { tsconfig: false } as never,
    ssr: { external: ['svelte', 'svelte/internal/server'], optimizeDeps: { noDiscovery: true, include: [] } },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [
      {
        name: 'stub-app-state',
        enforce: 'pre',
        resolveId: (id) => (id === '$app/state' ? '\0app-state' : null),
        load: (id) => (id === '\0app-state' ? 'export const page = new Proxy({}, { get: (_, k) => globalThis.__page[k] });' : null),
      },
      svelte({ configFile: false, compilerOptions: { dev: false } }),
    ],
  });
  ErrorPage = (await vite.ssrLoadModule('/routes/+error.svelte')).default as Component;
}, 60_000);
afterAll(async () => { await vite?.close(); rmSync(cacheDir, { recursive: true, force: true }); });

const SESSION = { user: { name: 'Ada Lovelace' } };
function html(status: number, o: { signedIn?: boolean; message?: string; url?: string } = {}): string {
  g.__page = { status, data: o.signedIn === false ? {} : { session: SESSION }, error: { message: o.message ?? 'a message' }, url: new URL(o.url ?? 'https://app.qa.test/no-such-page') };
  return render(ErrorPage, { props: {} }).body;
}
const text = (markup: string) => markup.replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

const NOT_FOUND = 'There’s nothing at this address';
const NOT_FOUND_BODY = 'The link may be mistyped or out of date, or the page has moved. Nothing in your books has changed.';
const SERVER = 'This page didn’t load';
const SERVER_BODY = 'Something went wrong on our side, not in anything you did. Try again in a moment.';

describe('the error page, signed in', () => {
  it('404: DESIGN’s heading and body, one way on (Go to Dashboard), no Try again  [red if: Kit’s “404 Not Found”, a changed word, or a second action]', () => {
    const t = text(html(404));
    expect(t).toContain(NOT_FOUND);
    expect(t).toContain(NOT_FOUND_BODY);
    expect(t).toContain('Error 404');
    expect(html(404)).toMatch(/<h1[^>]*>\s*There’s nothing at this address\s*<\/h1>/);
    expect(html(404)).toMatch(/<a href="\/dashboard"[^>]*>Go to Dashboard<\/a>/);
    expect(t).not.toContain('Try again');
    expect(t).not.toContain(SERVER);
  });
  it('every status below 500 reads exactly as 404, so a page the user may not see reads as one that does not exist  [red if: a 401 or 403 says why, or names the status]', () => {
    const want = html(404);
    for (const s of [400, 401, 403, 405, 410, 429, 499]) expect(html(s), String(s)).toBe(want);
  });
  it('500 and above: the server-error state, Try again first then Go to Dashboard, no 404 chip  [red if: a server error reads as not found, or has no Try again]', () => {
    const m = html(500);
    const t = text(m);
    expect(t).toContain(SERVER);
    expect(t).toContain(SERVER_BODY);
    expect(t).not.toContain('Error 404');
    expect(t).not.toContain(NOT_FOUND);
    expect(m).toMatch(/<h1[^>]*>\s*This page didn’t load\s*<\/h1>/);
    expect(m.indexOf('Try again'), 'Try again comes before Go to Dashboard').toBeGreaterThan(-1);
    expect(m.indexOf('Try again')).toBeLessThan(m.indexOf('Go to Dashboard'));
    for (const s of [502, 503, 599]) expect(html(s), String(s)).toBe(m);
  });
  it('shows no part of the address and none of the error’s message: a marker in the path, the query, the fragment and the message is absent, and a percent-encoded path is not echoed either  [red if: page.url or page.error reaches the markup]', () => {
    for (const status of [404, 500]) {
      const m = html(status, { message: 'MSG-MARKER', url: 'https://app.qa.test/PATH-MARKER/%3Cb%3E%E2%80%AE?q=QUERY-MARKER#FRAG-MARKER' });
      for (const marker of ['PATH-MARKER', 'QUERY-MARKER', 'FRAG-MARKER', 'MSG-MARKER', '%3Cb%3E', '%E2%80%AE']) expect(m, `${status} ${marker}`).not.toContain(marker);
      expect(m).not.toMatch(/title="/);
    }
  });
});

describe('the error page, signed out', () => {
  it('404: the bare layout with the wordmark and Sign in, and no way into the shell  [red if: Go to Dashboard shows to a visitor, or the signed-in sentence about their books does]', () => {
    const m = html(404, { signedIn: false });
    const t = text(m);
    expect(t).toContain('Polycarpic');
    expect(t).toContain(NOT_FOUND);
    expect(t).toContain('The link may be mistyped or out of date, or the page has moved.');
    expect(t).not.toContain('Nothing in your books has changed');
    expect(m).toMatch(/<a href="\/sign-in"[^>]*>Sign in<\/a>/);
    expect(m).not.toContain('Go to Dashboard');
  });
  it('500: the server-error words and Try again, with no Sign in and no Dashboard  [red if: a visitor is sent into the app by an error page]', () => {
    const m = html(500, { signedIn: false });
    expect(text(m)).toContain(SERVER);
    expect(text(m)).toContain('Try again');
    expect(m).not.toContain('Go to Dashboard');
    expect(m).not.toMatch(/href="\/dashboard"/);
  });
});
