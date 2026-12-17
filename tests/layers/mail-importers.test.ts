// POLY-190 C13 (ruling §5): only the packages ruled may import @poly/mail. layers.json's `allow` is what scripts/layers/check.mjs enforces (an
// undeclared dependency is refused), so the set of packages that allow `mail` or a mail subpath is pinned exactly here. Pure: reads layers.json.
// Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const L = JSON.parse(readFileSync(join(ROOT, 'layers.json'), 'utf8')) as { packages: Record<string, { allow?: string[] }> };

const importers = (): string[] =>
  Object.entries(L.packages)
    .filter(([, def]) => (def.allow ?? []).some((a) => a === 'mail' || a.startsWith('mail/')))
    .map(([name]) => name)
    .sort();

describe('C13 the packages that may import @poly/mail', () => {
  it('are exactly auth, auth-app and worker  [red if: mail is added to web\'s allow, or to any other package\'s]', () => {
    expect(importers()).toEqual(['auth', 'auth-app', 'worker']);
  });
});
