// DESIGN step-up: the two other ways to pass are a matched pair of quiet buttons with icons, and keep the names the specs find them by.
// The suite has no Svelte transform and no DOM, so a Vite server with the Svelte plugin loads the component, rendered on the server.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
let html = '';

beforeAll(async () => {
  vite = await createServer({
    configFile: false,
    cacheDir,
    root: fileURLToPath(new URL('..', import.meta.url)),
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false },
    // As in vitest.config.ts: tsconfig.json extends a file `svelte-kit sync` generates, which a fresh checkout lacks.
    oxc: { tsconfig: false } as never,
    // One copy of svelte's server runtime: the component's and the one `render` comes from.
    ssr: { external: ['svelte', 'svelte/internal/server'], optimizeDeps: { noDiscovery: true, include: [] } },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [svelte({ configFile: false, compilerOptions: { dev: false } })],
  });
  const AltMethods = (await vite.ssrLoadModule('/second-step/AltMethods.svelte')).default as Component<{ onpasskey: () => void; onbackup: () => void }>;
  html = render(AltMethods, { props: { onpasskey: () => {}, onbackup: () => {} } }).body;
}, 60_000);
afterAll(async () => { await vite?.close(); rmSync(cacheDir, { recursive: true, force: true }); });

/** Each button's markup, and the words in it. */
const buttons = () => html.match(/<button[\s\S]*?<\/button>/g) ?? [];
const words = (markup: string) => markup.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').trim();

describe('AltMethods', () => {
  it('is two buttons with the same look, each with a hidden icon and its own name  [red if: a name changes or the icon joins it]', () => {
    expect(buttons().map(words)).toEqual(['Use a passkey instead', 'Use a backup code']);
    for (const b of buttons()) expect(b).toContain('aria-hidden="true"');
    expect(new Set(buttons().map((b) => /class="([^"]*)"/.exec(b)![1])).size).toBe(1);
    expect(buttons().every((b) => b.includes('type="button"'))).toBe(true);
  });
  it('draws no separator, is not underlined at rest, and stacks on a phone  [red if: the links and their dot come back]', () => {
    expect(html).not.toContain('·');
    for (const b of buttons()) expect(/class="([^"]*)"/.exec(b)![1].split(' ')).not.toContain('underline');
    expect(html).toContain('max-md:flex-col');
  });
  it('is what Confirm it is you renders for them', () => {
    const dialog = readFileSync(new URL('./ConfirmItsYou.svelte', import.meta.url), 'utf8');
    expect(dialog).toContain("<AltMethods onpasskey={usePasskey} onbackup={() => begin('backup_code')} />");
    expect(dialog).not.toContain('Use a passkey instead</button>');
  });
});
