// POLY-129 criterion 4: the attributes the menu item is rendered with. bits-ui's props carry aria-disabled="false", and they must lose.
// The suite has no Svelte transform and no DOM, so a Vite server with the Svelte plugin loads the component, rendered on the server.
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
let MenuAction: Component<{ item: Record<string, unknown>; unavailable: boolean; reasonId: string }>;

beforeAll(async () => {
  vite = await createServer({
    configFile: false,
    cacheDir,
    root: fileURLToPath(new URL('.', import.meta.url)),
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false },
    // As in vitest.config.ts: tsconfig.json extends a file `svelte-kit sync` generates, which a fresh checkout lacks.
    oxc: { tsconfig: false } as never,
    // One copy of svelte's server runtime: the component's and the one `render` below comes from.
    ssr: { external: ['svelte', 'svelte/internal/server'], optimizeDeps: { noDiscovery: true, include: [] } },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [svelte({ configFile: false, compilerOptions: { dev: false } })],
  });
  MenuAction = (await vite.ssrLoadModule('/MenuAction.svelte')).default as typeof MenuAction;
}, 60_000);
afterAll(async () => { await vite?.close(); rmSync(cacheDir, { recursive: true, force: true }); });

const bits = { role: 'menuitem', tabindex: -1, 'aria-disabled': 'false' };
const html = (unavailable: boolean) => render(MenuAction, { props: { item: bits, unavailable, reasonId: 'why-1' } }).body;

describe('MenuAction', () => {
  it('renders aria-disabled="true" and the reason on an unavailable action  [red if: bits-uis "false" wins]', () => {
    expect(html(true)).toContain('aria-disabled="true"');
    expect(html(true)).not.toContain('aria-disabled="false"');
    expect(html(true)).toContain('aria-describedby="why-1"');
  });
  it('renders neither on an available one', () => {
    expect(html(false)).not.toContain('aria-disabled');
    expect(html(false)).not.toContain('aria-describedby');
  });
  it('keeps bits-uis role and tab order, so the arrow keys still reach it', () => {
    expect(html(true)).toContain('role="menuitem"');
    expect(html(true)).toContain('tabindex="-1"');
  });
});
