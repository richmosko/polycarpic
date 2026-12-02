// POLY-181 / seceng review B4 (SECURITY C-03 "The held sign-in"): the held sign-in page has no server code, so it is the same page for every
// caller. Any load, layout load or action file beside it would be where an account-dependent answer could start. [red if: one appears]
import { readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('/sign-in/second-step', () => {
  it('holds exactly one route file, +page.svelte  [red if: a +page.server, +page.ts, +layout or +server file is added]', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    expect(readdirSync(here).filter((f) => f.startsWith('+')).sort()).toEqual(['+page.svelte']);
  });
});
