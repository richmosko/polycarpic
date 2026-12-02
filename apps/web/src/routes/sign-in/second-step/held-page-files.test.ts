// POLY-181 / seceng review B4 (SECURITY C-03 "The held sign-in"): the held sign-in page has no server code, so it is the same page for every
// caller. Any load, layout load or action file beside it, or in the /sign-in layout above it, would be where an account-dependent answer could
// start. [red if: one appears]
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const routeFiles = (dir: string) => readdirSync(dir).filter((f) => f.startsWith('+')).sort();

describe('/sign-in/second-step', () => {
  it('holds exactly one route file, +page.svelte  [red if: a +page.server, +page.ts, +layout or +server file is added]', () => {
    expect(routeFiles(here)).toEqual(['+page.svelte']);
  });

  it('has no layout load or server file in /sign-in itself, which every page below it inherits  [red if: a +layout.server.ts, +layout.ts or +layout.svelte lands in routes/sign-in]', () => {
    const up = join(here, '..');
    expect(routeFiles(up).filter((f) => f.startsWith('+layout'))).toEqual([]);
    // Positive control: the check reads the real directory, which holds /sign-in's own page.
    expect(routeFiles(up)).toContain('+page.svelte');
  });
});
