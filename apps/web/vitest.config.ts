import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// POLY-252: each run has a Vite cache folder of its own (removed when the run ends). Two runs at once shared node_modules/.vite/vitest and
// failed with ENOTEMPTY when both renamed deps___vitest___temp_* into place.
const cacheDir = mkdtempSync(join(tmpdir(), 'poly-vitest-web-'));
process.once('exit', () => rmSync(cacheDir, { recursive: true, force: true }));

// POLY-128 R1: Playwright's tests/e2e/*.spec.ts never runs under vitest.
// The tests need no SvelteKit types; `tsconfig.json` extends the `$app/tsconfig` that `svelte-kit sync` generates,
// which a fresh checkout lacks, so the transform is told not to read any tsconfig.
// POLY-133 R11: the Svelte plugin lets a test render a component through `svelte/server`.
export default defineConfig({
  cacheDir,
  plugins: [svelte()],
  // vite 8 reads this at runtime; its OxcOptions type does not list it yet.
  oxc: { tsconfig: false } as never,
  // POLY-143: tests/unit holds the tests of the e2e helper modules (Playwright's testDir is tests/e2e, which also matches *.test.ts).
  test: { include: ['src/**/*.test.ts', 'tests/unit/*.test.ts'] },
});
