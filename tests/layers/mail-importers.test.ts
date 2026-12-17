// POLY-190 C13 (ruling §5 C13): only the packages ruled may import @poly/mail. Confinement is package-level: layers.json `allow` lists mail for auth,
// auth-app and worker, and scripts/layers/check.mjs refuses an undeclared dependency. This pins that set exactly; the plant (web given mail) is
// run on a copy. File-level confinement is not ruled. Pure: reads layers.json. Green today: C13 is met in the tree, and the pin is its guard.
// Titles end [red if: <fault>].
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const L: { packages: Record<string, { allow: string[] }> } = JSON.parse(readFileSync(join(ROOT, 'layers.json'), 'utf8'));

/** Every package whose allow names mail or one of its subpaths. */
const importers = (l = L) => Object.entries(l.packages).filter(([, d]) => d.allow.some((a) => a === 'mail' || a.startsWith('mail/'))).map(([n]) => n).sort();

describe('C13: the @poly/mail importers', () => {
  it('exactly auth, auth-app and worker may import @poly/mail  [red if: another package (web) is allowed mail]', () => {
    expect(importers()).toEqual(['auth', 'auth-app', 'worker']);
  });
  it('the pin turns red when web is given mail (the plant, on a copy of layers.json)  [red if: the pin reads anything but the allow lists]', () => {
    const planted = structuredClone(L);
    planted.packages.web!.allow.push('mail');
    expect(importers(planted)).not.toEqual(['auth', 'auth-app', 'worker']);
    expect(importers(planted)).toContain('web');
  });
  it('no package that may import mail sits in web\'s layer chain: web does not allow auth (only auth/web), worker or auth-app  [red if: web reaches the mailer through a package that holds it]', () => {
    const web = L.packages.web!.allow;
    for (const p of ['auth', 'auth-app', 'worker']) expect(web, p).not.toContain(p);
  });
});
