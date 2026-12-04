// POLY-186 criterion 2: infra/ci/auth-route-count.mjs prints the sign-in route count from the source list (POLY-143 D8), one
// integer line, and no number is kept in the script. Runs where packages are installed (release-lint, the image job). Runs alone.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOT, ci } from './helpers.ts';

describe('infra/ci/auth-route-count.mjs (POLY-186)', () => {
  it('exists  [red if: the script is missing]', () => expect(existsSync(ci('auth-route-count.mjs'))).toBe(true));
  it('prints exactly Object.keys(AUTH_ROUTES).length from the real module  [red if: the count differs or the output is not one integer line]', async () => {
    const r = spawnSync('node', [ci('auth-route-count.mjs')], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const m = (await import('../../packages/auth/src/route-policy.ts')) as { AUTH_ROUTES: object };
    expect(r.stdout).toBe(`${Object.keys(m.AUTH_ROUTES).length}\n`);
  });
  it('keeps no number: the script holds no literal route count  [red if: a number is hard-coded or the module is not read]', () => {
    const src = existsSync(ci('auth-route-count.mjs')) ? readFileSync(ci('auth-route-count.mjs'), 'utf8') : '';
    expect(src.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n')).not.toMatch(/(?<![\w.])\d{2,}(?![\w.])/);
    expect(src).toMatch(/route-policy/);
  });
});
